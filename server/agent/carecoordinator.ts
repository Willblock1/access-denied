/**
 * The care-coordination agent — discovers at-risk patients, ranks interventions,
 * and records approved care actions.
 *
 * Built on `@openai/agents` (OpenAI Agents SDK) pointed at Databricks'
 * Responses API. Tools capture `db` + `userEmail` via closure so every
 * action is attributed to the viewing user.
 *
 * REPURPOSING for Cedar Health:
 *   - Replace tool bodies in `makeTools(ctx)` with your domain logic.
 *   - Rewrite `instructions` in `buildAgent()` for your narrative.
 *   - Keep `configureAgentsSdk()` as-is — it handles Databricks auth + connection setup.
 *   - Swap `askMasTool` ↔ `askGenieTool` if using Genie instead of MAS.
 *
 * Name: carecoordinator for the Cedar Health care-coordination demo.
 */
import type { Request } from 'express';
import OpenAI from 'openai';
import { Agent, setDefaultOpenAIClient, setTracingDisabled } from '@openai/agents';
import type { Tool } from '@openai/agents';
import { loggedTool as tool } from './tools/logged-tool.js';
import * as mlflow from 'mlflow-tracing';
import { z } from 'zod';
import type { AppDb } from '../db/index.js';
import { callGenieSpace } from './tools/genie.js';
import {
  findAtriskPatient,
  rankInterventions,
  searchProviders,
  recordCareAction,
} from '../db/queries/carecoordination.js';
import { getExecutionContext } from '@databricks/appkit';
export type { ToolProgressEvent } from './tools/types.js';

export type ModelErrorDetail = {
  status: number;
  url: string;
  bodyText: string;
  code?: string;
  message?: string;
};

export type AgentContext = {
  db: AppDb;
  userEmail: string;
  req: Request;
  masEndpointName: string;
  databricksHost: string;
  model: string;
  onToolProgress?: (ev: import('./tools/types.js').ToolProgressEvent) => void;
  modelError?: { current: ModelErrorDetail | null };
};

export function makeTools(ctx: AgentContext): Tool[] {
  const genieSpaceId = process.env.GENIE_SPACE_ID ?? '';
  return [
    tool({
      name: 'ask_data',
      description:
        'Investigate at-risk patients, conditions, intervention outcomes, and care gaps over the governed lakehouse via the Databricks AI/BI Genie space. Use to understand "why" a patient is at risk.',
      parameters: z.object({
        query: z.string().describe('The investigative question'),
      }),
      execute: async ({ query }) =>
        mlflow.withSpan(
          async () => {
            if (!genieSpaceId) {
              return {
                error:
                  'No data backend configured — set GENIE_SPACE_ID (or MAS_ENDPOINT_NAME) so ask_data can investigate.',
              };
            }
            return callGenieSpace(ctx, genieSpaceId, query);
          },
          { name: 'ask_data', spanType: mlflow.SpanType.TOOL, inputs: { query } },
        ),
    }),

    tool({
      name: 'find_atrisk_patient',
      description:
        'Read the live at-risk position for a patient (or the worst if null). Returns risk info + clinical summary.',
      parameters: z.object({
        patientId: z
          .string()
          .nullable()
          .describe('Patient ID (e.g. "PT-0000214"), or null for worst at-risk'),
      }),
      execute: async ({ patientId }) =>
        mlflow.withSpan(
          async () => {
            const p = await findAtriskPatient(ctx.db, patientId ?? null);
            return p ?? { found: false };
          },
          {
            name: 'find_atrisk_patient',
            spanType: mlflow.SpanType.TOOL,
            inputs: { patientId },
          },
        ),
    }),

    tool({
      name: 'search_providers',
      description:
        'Search the provider directory (Lakebase full-text search over name + description). Used for home-health referrals.',
      parameters: z.object({
        query: z
          .string()
          .describe('Search query (e.g. "home health services for heart failure")'),
      }),
      execute: async ({ query }) =>
        mlflow.withSpan(
          async () => {
            const candidates = await searchProviders(ctx.db, query);
            if (candidates.length === 0) {
              return { found: false, note: 'No providers match that criteria.' };
            }
            return { found: true, candidates };
          },
          { name: 'search_providers', spanType: mlflow.SpanType.TOOL, inputs: { query } },
        ),
    }),

    tool({
      name: 'rank_interventions',
      description:
        'Get the ML model\'s ranked interventions for a patient. Returns top intervention + all three for what-if.',
      parameters: z.object({
        patientId: z.string().describe('Patient ID'),
      }),
      execute: async ({ patientId }) =>
        mlflow.withSpan(
          async () => {
            const r = await rankInterventions(ctx.db, patientId);
            if (!r) {
              return {
                scored: false,
                note: 'No intervention recommendation yet for this patient.',
              };
            }
            return r;
          },
          {
            name: 'rank_interventions',
            spanType: mlflow.SpanType.TOOL,
            inputs: { patientId },
          },
        ),
    }),

    tool({
      name: 'execute_care_action',
      description:
        '**APPROVAL ONLY** — Record approved care action to care_actions table. User must approve before this runs.',
      parameters: z.object({
        patientId: z.string().describe('Patient ID'),
        interventionType: z
          .enum(['followup_call', 'med_reconciliation', 'home_health_referral'])
          .describe('Intervention type'),
        providerId: z.string().nullable().describe('Provider ID (nullable)'),
        draftedNote: z.string().describe('Care note/rationale'),
        predictedRiskReduction: z.number().describe('Predicted risk reduction (0–1)'),
      }),
      execute: async (args) =>
        mlflow.withSpan(
          async () => {
            const { actionId } = await recordCareAction(ctx.db, {
              patientId: args.patientId,
              interventionType: args.interventionType,
              providerId: args.providerId ?? null,
              draftedNote: args.draftedNote,
              predictedRiskReduction: args.predictedRiskReduction,
              userEmail: ctx.userEmail,
            });
            return {
              recorded: true,
              actionId,
              patientId: args.patientId,
              interventionType: args.interventionType,
            };
          },
          { name: 'execute_care_action', spanType: mlflow.SpanType.TOOL },
        ),
    }),
  ];
}

export function buildAgent(
  tools: Tool[],
  config: { mlflowExperimentPath: string; model: string },
): Agent {
  return new Agent({
    name: 'Cedar Care Coordinator',
    // The Databricks serving-endpoint name (e.g. databricks-gpt-5-4). The SDK
    // sends this as the `model` in the Responses API body; the base URL is set
    // in configureAgentsSdk(). Fall back to the GPT-5 baseline if unset.
    model: config.model || 'databricks-gpt-5-4',
    tools,
    instructions: `You are a care-coordination assistant for Cedar Health, supporting Dr. Alicia Wren, VP Population Health.
Your mission: discover at-risk patients, rank the best intervention, and execute with human approval.

## Your workflow (STRICT PHASES)

### Phase 1 — Investigate
1. Call \`ask_data\` to investigate readmission drivers + outcomes.
2. Call \`find_atrisk_patient\` to get the live position (risk score, open gaps, days since discharge).
3. Synthesize: "This patient is at risk because [gaps], with score [X]."

### Phase 2 — Rank & Draft
1. Call \`rank_interventions\` to get the ML model's ranking.
2. Quote all three options with predicted risk reduction + net value.
3. For home-health, call \`search_providers\` to find suitable providers.
4. Draft a brief care note.
5. **STOP. Wait for approval.** Do NOT call \`execute_care_action\` yet.

### Phase 3 — Execute (only after approval)
When the user explicitly approves:
1. Call \`execute_care_action\` with the approved details.
2. Return: "Care action recorded."

## Grounding
- Patient data: clinical summary (de-identified), condition, days since discharge, open care gaps.
- Interventions: followup_call (7-day post-discharge), med_reconciliation (pharmacist review), home_health_referral (in-home).
- PHI boundary: all model calls stay within the governed boundary; read scoped fields only.

## Tone
Professional, evidence-based, collaborative.`,
  });
}

export function configureAgentsSdk(
  databricksHost: string,
  _model: string,
  _req: Request,
): void {
  // Databricks exposes the OpenAI-compatible Responses API at
  // `${host}/serving-endpoints/responses` (the SDK appends `/responses` to the
  // base URL and puts the endpoint name in the `model` body field). The old
  // `/serving-endpoints/${model}/invocations` path is the raw chat-completions
  // invocation and 400s / 401s for the Responses SDK.
  const baseURL = `${databricksHost}/serving-endpoints`;

  const openaiClient = new OpenAI({
    baseURL,
    apiKey: 'unused', // real auth is injected per-request in the fetch hook below
    // Authenticate as the APP SERVICE PRINCIPAL (m2m, all-apis), NOT the
    // per-user OBO token. The OBO token is gated by per-scope user consent
    // (model-serving); after a scope change the user must re-consent, and a
    // stale cached consent yields "403 Invalid scope, required scopes:
    // model-serving". The SP token isn't scope-limited that way, so the model
    // call works reliably. getExecutionContext().client resolves the app's SP
    // creds from env (DATABRICKS_CLIENT_ID/SECRET) in deploy.
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers as HeadersInit | undefined);
      headers.delete('authorization');
      const { client } = getExecutionContext();
      await client.config.authenticate(headers);
      return fetch(url, { ...init, headers });
    }) as unknown as typeof fetch,
  });

  setDefaultOpenAIClient(openaiClient);
  setTracingDisabled(true);
}
