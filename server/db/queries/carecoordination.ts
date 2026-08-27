/**
 * Care coordination query helpers for the Cedar Health demo.
 * Used by the carecoordinator agent tools (Layer 2 + Layer 3).
 *
 * Reads the read-only Delta mirrors (app.patient_position, app.open_atrisk,
 * app.intervention_recommendations, app.providers) and writes the coordinator's
 * approved actions to app.care_actions.
 */
import { desc, eq, sql } from 'drizzle-orm';
import type { AppDb } from '../index.js';
import {
  patientPosition,
  openAtrisk,
  interventionRecommendations,
  careActions,
} from '../schema.js';

export type AtriskPatient = {
  patientId: string;
  primaryCondition: string | null;
  readmissionRiskScore: number | null;
  daysSinceDischarge: number | null;
  openGapCount: number | null;
  hasOpenFollowup: boolean | null;
  hasOpenMedRecon: boolean | null;
  readmissionExposureUsd: number | null;
  clinicalSummary: string | null;
};

export type InterventionRanking = {
  patientId: string;
  recommendedIntervention: 'followup_call' | 'med_reconciliation' | 'home_health_referral';
  recommendedProviderId: string | null;
  predictedRiskReduction: number | null;
  predictedNetValueUsd: number | null;
  interventionRanking: Array<{
    intervention: string;
    predictedRiskReduction: number;
    predictedNetValueUsd: number;
    providerId?: string;
  }>;
};

export type ProviderResult = {
  providerId: string;
  providerName: string;
  specialty: string | null;
  programType: string;
  acceptingReferrals: boolean | null;
};

/**
 * Layer 2a — find the live at-risk position for a patient, or (patientId null)
 * the worst open at-risk patient by readmission exposure.
 * Reads app.open_atrisk (to pick the worst / confirm at-risk) + app.patient_position.
 */
export async function findAtriskPatient(
  db: AppDb,
  patientId: string | null,
): Promise<AtriskPatient | null> {
  let pid = patientId;
  if (!pid) {
    const worst = await db
      .select({ patientId: openAtrisk.patientId })
      .from(openAtrisk)
      .orderBy(desc(openAtrisk.readmissionExposureUsd))
      .limit(1);
    if (worst.length === 0) return null;
    pid = worst[0].patientId;
  }

  const rows = await db
    .select()
    .from(patientPosition)
    .where(eq(patientPosition.patientId, pid))
    .limit(1);
  if (rows.length === 0) return null;

  const p = rows[0];
  return {
    patientId: p.patientId,
    primaryCondition: p.primaryCondition,
    readmissionRiskScore: p.readmissionRiskScore,
    daysSinceDischarge: p.daysSinceDischarge,
    openGapCount: p.openGapCount,
    hasOpenFollowup: p.hasOpenFollowup,
    hasOpenMedRecon: p.hasOpenMedRecon,
    readmissionExposureUsd: p.readmissionExposureUsd,
    clinicalSummary: p.clinicalSummary,
  };
}

/**
 * Layer 2b — read the ML model's ranked interventions for a patient
 * (app.intervention_recommendations, mirrored from gold_intervention_recommendations).
 */
export async function rankInterventions(
  db: AppDb,
  patientId: string,
): Promise<InterventionRanking | null> {
  const rows = await db
    .select()
    .from(interventionRecommendations)
    .where(eq(interventionRecommendations.patientId, patientId))
    .limit(1);
  if (rows.length === 0 || !rows[0].recommendedIntervention) return null;

  const r = rows[0];
  return {
    patientId: r.patientId,
    recommendedIntervention: r.recommendedIntervention,
    recommendedProviderId: r.recommendedProviderId,
    predictedRiskReduction: r.predictedRiskReduction,
    predictedNetValueUsd: r.predictedNetValueUsd,
    interventionRanking: (r.interventionRanking ?? []).map((o) => ({
      intervention: o.intervention,
      predictedRiskReduction: o.predictedRiskReduction,
      predictedNetValueUsd: o.predictedNetValueUsd,
      ...(o.providerId ? { providerId: o.providerId } : {}),
    })),
  };
}

/**
 * Layer 2c — provider search over app.providers. Uses Postgres full-text
 * search (websearch_to_tsquery) over provider_name + description, ranked by
 * relevance. Falls back to a broad ILIKE when FTS finds nothing (e.g. very
 * short queries), so the home-health referral flow always returns candidates.
 */
export async function searchProviders(
  db: AppDb,
  query: string,
): Promise<ProviderResult[]> {
  const q = (query ?? '').trim();
  if (!q) return [];

  const fts = await db.execute(sql`
    SELECT provider_id, provider_name, specialty, program_type, accepting_referrals
    FROM app.providers
    WHERE to_tsvector('english', coalesce(provider_name,'') || ' ' || coalesce(description,'') || ' ' || coalesce(specialty,''))
          @@ websearch_to_tsquery('english', ${q})
    ORDER BY ts_rank(
      to_tsvector('english', coalesce(provider_name,'') || ' ' || coalesce(description,'')),
      websearch_to_tsquery('english', ${q})
    ) DESC
    LIMIT 8
  `);
  let list = (fts as { rows?: Record<string, unknown>[] }).rows ?? (fts as unknown as Record<string, unknown>[]);

  if (!list || list.length === 0) {
    const like = `%${q}%`;
    const fallback = await db.execute(sql`
      SELECT provider_id, provider_name, specialty, program_type, accepting_referrals
      FROM app.providers
      WHERE provider_name ILIKE ${like}
         OR description ILIKE ${like}
         OR specialty ILIKE ${like}
         OR program_type ILIKE ${like}
      LIMIT 8
    `);
    list = (fallback as { rows?: Record<string, unknown>[] }).rows ?? (fallback as unknown as Record<string, unknown>[]);
  }

  return (list ?? []).map((r) => ({
    providerId: String(r.provider_id),
    providerName: String(r.provider_name ?? ''),
    specialty: (r.specialty as string | null) ?? null,
    programType: String(r.program_type ?? ''),
    acceptingReferrals: (r.accepting_referrals as boolean | null) ?? null,
  }));
}

/**
 * Layer 3 — record an approved care action. Transactional insert into
 * app.care_actions with an audit-trail entry attributed to the approving user.
 */
export async function recordCareAction(
  db: AppDb,
  args: {
    patientId: string;
    interventionType: 'followup_call' | 'med_reconciliation' | 'home_health_referral';
    providerId: string | null;
    draftedNote: string;
    predictedRiskReduction: number;
    userEmail: string;
  },
): Promise<{ actionId: string }> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(careActions)
      .values({
        patientId: args.patientId,
        interventionType: args.interventionType,
        providerId: args.providerId,
        draftedNote: args.draftedNote,
        predictedRiskReduction: args.predictedRiskReduction,
        status: 'approved',
        approvedBy: args.userEmail,
        auditTrail: [
          {
            at: now.toISOString(),
            by: args.userEmail,
            action: 'assigned',
            notes: 'Care action recorded',
            tool: 'execute_care_action',
          },
        ],
        decidedAt: now,
      })
      .returning({ id: careActions.id });
    return { actionId: inserted[0].id };
  });
}
