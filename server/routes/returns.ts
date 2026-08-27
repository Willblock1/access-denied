import type { Application, Request, Response } from 'express';
import express from 'express';
import type { AppDb } from '../db/index.js';
import { getCurrentUserEmail } from '../lib/user.js';
import {
  listAtriskPatients,
  getQueueSummary,
  getPatientDetail,
  getMetroBreakdown,
  assignIntervention,
  type PatientRow,
  type QueueStatus,
  type InterventionType,
} from '../db/queries/returns.js';

/**
 * Care-coordination queue routes — the at-risk patient queue, KPI summary,
 * metro breakdown, patient detail, and the "assign an intervention" write.
 * Drives the Operations (Care Coordinator) page.
 *
 * NOTE: paths keep the `/api/returns` + `/api/facilities` + `/api/customers`
 * prefixes the client historically used, but everything they return is the
 * Cedar Health care-coordination domain (patients / risk / interventions).
 */
const VALID_INTERVENTIONS: InterventionType[] = [
  'followup_call',
  'med_reconciliation',
  'home_health_referral',
];

export function registerReturnsRoutes(
  app: Application,
  deps: { db: AppDb },
): void {
  const { db } = deps;
  const r = express.Router();

  // GET /api/returns — the at-risk patient queue (filter by status/condition, sort).
  r.get('/', async (req: Request, res: Response) => {
    try {
      const status = req.query.status as QueueStatus | undefined;
      const condition = req.query.condition as string | undefined;
      const sort = (req.query.sort as string | undefined) ?? 'risk';

      let rows: PatientRow[] = await listAtriskPatients(db);
      if (status) rows = rows.filter((p) => p.status === status);
      if (condition) rows = rows.filter((p) => p.primaryCondition === condition);

      const by: Record<string, (a: PatientRow, b: PatientRow) => number> = {
        risk: (a, b) => (b.readmissionRiskScore ?? 0) - (a.readmissionRiskScore ?? 0),
        exposure: (a, b) =>
          (b.readmissionExposureUsd ?? 0) - (a.readmissionExposureUsd ?? 0),
        gaps: (a, b) => (b.openGapCount ?? 0) - (a.openGapCount ?? 0),
      };
      rows.sort(by[sort] ?? by.risk);
      res.json(rows);
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });

  // GET /api/returns/summary — KPI tiles.
  r.get('/summary', async (_req: Request, res: Response) => {
    try {
      res.json(await getQueueSummary(db));
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });

  // GET /api/returns/by-city — metro bubble map buckets.
  r.get('/by-city', async (_req: Request, res: Response) => {
    try {
      res.json(await getMetroBreakdown(db));
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });

  // GET /api/returns/:id — patient detail (+ recommendation + activity).
  r.get('/:id', async (req: Request, res: Response) => {
    try {
      const detail = await getPatientDetail(db, String(req.params.id));
      if (!detail) {
        res.status(404).json({ error: 'Patient not found' });
        return;
      }
      res.json(detail);
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });

  // POST /api/returns/:id/decide — assign an intervention (writes a care_action).
  // Body: { decision: InterventionType, notes?: string }
  r.post('/:id/decide', async (req: Request, res: Response) => {
    try {
      const patientId = String(req.params.id);
      const decision = req.body?.decision as InterventionType | undefined;
      const notes = (req.body?.notes as string | undefined) ?? null;
      if (!decision || !VALID_INTERVENTIONS.includes(decision)) {
        res.status(400).json({
          error: `decision must be one of: ${VALID_INTERVENTIONS.join(', ')}`,
        });
        return;
      }
      const result = await assignIntervention(db, {
        patientId,
        intervention: decision,
        notes,
        userEmail: getCurrentUserEmail(req),
      });
      res.json({ ok: true, ...result });
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });

  app.use('/api/returns', r);
}
