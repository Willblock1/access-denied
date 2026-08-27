/**
 * Care-coordination queue queries (Cedar Health).
 *
 * Powers the Operations page: the at-risk patient queue, KPI summary, patient
 * detail (+ intervention recommendation + care-action activity), a metro
 * breakdown for the map, and the "assign an intervention" write.
 *
 * Reads the read-only Delta mirrors (app.open_atrisk, app.patient_position,
 * app.intervention_recommendations) + the writable app.care_actions.
 */
import { sql } from 'drizzle-orm';
import type { AppDb } from '../index.js';
import { recordCareAction } from './carecoordination.js';
import type { AuditEntry, InterventionOption } from '../schema.js';

export type { AuditEntry };

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] =>
  (r as { rows?: Row[] }).rows ?? (r as Row[]) ?? [];
const num = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);
const bool = (v: unknown): boolean | null =>
  v === null || v === undefined ? null : Boolean(v);

export type QueueStatus = 'open' | 'assigned' | 'completed';
export type InterventionType =
  | 'followup_call'
  | 'med_reconciliation'
  | 'home_health_referral';

/** Map the latest care_action status onto the queue's coarse status. */
function queueStatus(actionStatus: string | null): QueueStatus {
  if (actionStatus === 'completed') return 'completed';
  if (actionStatus === 'approved' || actionStatus === 'pending') return 'assigned';
  return 'open';
}

export type PatientRow = {
  id: string;
  patientId: string;
  primaryCondition: string | null;
  riskBand: string | null;
  readmissionRiskScore: number | null;
  daysSinceDischarge: number | null;
  openGapCount: number | null;
  hasOpenFollowup: boolean | null;
  hasOpenMedRecon: boolean | null;
  readmissionExposureUsd: number | null;
  homeMetro: string | null;
  recommendedIntervention: InterventionType | null;
  predictedRiskReduction: number | null;
  status: QueueStatus;
  assignedIntervention: InterventionType | null;
};

/**
 * The full at-risk queue (open_atrisk ⋈ patient_position ⋈ latest recommendation
 * + latest care action). ~300 rows; the route filters/sorts in memory.
 */
export async function listAtriskPatients(db: AppDb): Promise<PatientRow[]> {
  const res = await db.execute(sql`
    SELECT
      pp.patient_id,
      pp.primary_condition,
      pp.risk_band,
      pp.readmission_risk_score,
      pp.days_since_discharge,
      pp.open_gap_count,
      pp.has_open_followup,
      pp.has_open_med_recon,
      pp.readmission_exposure_usd,
      pp.home_metro,
      ir.recommended_intervention,
      ir.predicted_risk_reduction,
      ca.status            AS action_status,
      ca.intervention_type AS action_intervention
    FROM app.open_atrisk oa
    JOIN app.patient_position pp ON pp.patient_id = oa.patient_id
    LEFT JOIN app.intervention_recommendations ir ON ir.patient_id = oa.patient_id
    LEFT JOIN LATERAL (
      SELECT status, intervention_type
      FROM app.care_actions c
      WHERE c.patient_id = oa.patient_id
      ORDER BY c.created_at DESC
      LIMIT 1
    ) ca ON true
    ORDER BY pp.readmission_risk_score DESC NULLS LAST
  `);
  return rowsOf(res).map((r) => ({
    id: String(r.patient_id),
    patientId: String(r.patient_id),
    primaryCondition: (r.primary_condition as string | null) ?? null,
    riskBand: (r.risk_band as string | null) ?? null,
    readmissionRiskScore: num(r.readmission_risk_score),
    daysSinceDischarge: num(r.days_since_discharge),
    openGapCount: num(r.open_gap_count),
    hasOpenFollowup: bool(r.has_open_followup),
    hasOpenMedRecon: bool(r.has_open_med_recon),
    readmissionExposureUsd: num(r.readmission_exposure_usd),
    homeMetro: (r.home_metro as string | null) ?? null,
    recommendedIntervention: (r.recommended_intervention as InterventionType | null) ?? null,
    predictedRiskReduction: num(r.predicted_risk_reduction),
    status: queueStatus((r.action_status as string | null) ?? null),
    assignedIntervention: (r.action_intervention as InterventionType | null) ?? null,
  }));
}

export type QueueSummary = {
  atRiskCount: number;
  openGaps: number;
  exposureUsd: number;
  actionsTaken: number;
};

/** KPI tiles: at-risk count, open care gaps, readmission exposure $, actions taken. */
export async function getQueueSummary(db: AppDb): Promise<QueueSummary> {
  const agg = await db.execute(sql`
    SELECT
      COUNT(*)                       AS at_risk_count,
      COALESCE(SUM(pp.open_gap_count), 0)          AS open_gaps,
      COALESCE(SUM(pp.readmission_exposure_usd), 0) AS exposure_usd
    FROM app.open_atrisk oa
    JOIN app.patient_position pp ON pp.patient_id = oa.patient_id
  `);
  const actions = await db.execute(sql`
    SELECT COUNT(*) AS n FROM app.care_actions WHERE status <> 'cancelled'
  `);
  const a = rowsOf(agg)[0] ?? {};
  const c = rowsOf(actions)[0] ?? {};
  return {
    atRiskCount: num(a.at_risk_count) ?? 0,
    openGaps: num(a.open_gaps) ?? 0,
    exposureUsd: num(a.exposure_usd) ?? 0,
    actionsTaken: num(c.n) ?? 0,
  };
}

export type PatientActivity = {
  at: string;
  by: string;
  action: string;
  notes?: string;
  interventionType?: string;
  status?: string;
};

export type PatientDetail = {
  patientId: string;
  primaryCondition: string | null;
  ageBand: string | null;
  payer: string | null;
  homeMetro: string | null;
  clinicalSummary: string | null;
  daysSinceDischarge: number | null;
  readmissionRiskScore: number | null;
  openGapCount: number | null;
  hasOpenFollowup: boolean | null;
  hasOpenMedRecon: boolean | null;
  readmissionExposureUsd: number | null;
  riskBand: string | null;
  recommendedIntervention: InterventionType | null;
  recommendedProviderId: string | null;
  predictedRiskReduction: number | null;
  predictedNetValueUsd: number | null;
  interventionRanking: InterventionOption[];
  status: QueueStatus;
  activity: PatientActivity[];
};

export async function getPatientDetail(
  db: AppDb,
  patientId: string,
): Promise<PatientDetail | null> {
  const res = await db.execute(sql`
    SELECT
      pp.*,
      ir.recommended_intervention,
      ir.recommended_provider_id,
      ir.predicted_risk_reduction,
      ir.predicted_net_value_usd,
      ir.intervention_ranking
    FROM app.patient_position pp
    LEFT JOIN app.intervention_recommendations ir ON ir.patient_id = pp.patient_id
    WHERE pp.patient_id = ${patientId}
    LIMIT 1
  `);
  const p = rowsOf(res)[0];
  if (!p) return null;

  const actionsRes = await db.execute(sql`
    SELECT status, intervention_type, drafted_note, approved_by, audit_trail, created_at
    FROM app.care_actions
    WHERE patient_id = ${patientId}
    ORDER BY created_at DESC
  `);
  const actionRows = rowsOf(actionsRes);
  const latestStatus = (actionRows[0]?.status as string | null) ?? null;

  // Flatten care-action audit trails into a single activity timeline.
  const activity: PatientActivity[] = [];
  for (const a of actionRows) {
    const trail = (a.audit_trail as AuditEntry[] | null) ?? [];
    for (const e of trail) {
      activity.push({
        at: e.at,
        by: e.by,
        action: e.action,
        notes: e.notes,
        interventionType: (a.intervention_type as string | null) ?? undefined,
        status: (a.status as string | null) ?? undefined,
      });
    }
  }
  activity.sort((x, y) => (x.at < y.at ? 1 : -1));

  const rawRanking = (p.intervention_ranking as InterventionOption[] | null) ?? [];

  return {
    patientId: String(p.patient_id),
    primaryCondition: (p.primary_condition as string | null) ?? null,
    ageBand: (p.age_band as string | null) ?? null,
    payer: (p.payer as string | null) ?? null,
    homeMetro: (p.home_metro as string | null) ?? null,
    clinicalSummary: (p.clinical_summary as string | null) ?? null,
    daysSinceDischarge: num(p.days_since_discharge),
    readmissionRiskScore: num(p.readmission_risk_score),
    openGapCount: num(p.open_gap_count),
    hasOpenFollowup: bool(p.has_open_followup),
    hasOpenMedRecon: bool(p.has_open_med_recon),
    readmissionExposureUsd: num(p.readmission_exposure_usd),
    riskBand: (p.risk_band as string | null) ?? null,
    recommendedIntervention: (p.recommended_intervention as InterventionType | null) ?? null,
    recommendedProviderId: (p.recommended_provider_id as string | null) ?? null,
    predictedRiskReduction: num(p.predicted_risk_reduction),
    predictedNetValueUsd: num(p.predicted_net_value_usd),
    interventionRanking: rawRanking,
    status: queueStatus(latestStatus),
    activity,
  };
}

export type MetroBucket = {
  city: string;
  country: string;
  lat: number;
  lng: number;
  total: number;
  premium: number; // reused field name: # of critical-risk patients in the metro
  refund_usd: number; // reused field name: readmission exposure $ for the metro
};

export async function getMetroBreakdown(db: AppDb): Promise<MetroBucket[]> {
  const res = await db.execute(sql`
    SELECT
      pp.home_metro                                            AS city,
      'US'                                                     AS country,
      AVG(pp.patient_lat)                                      AS lat,
      AVG(pp.patient_lng)                                      AS lng,
      COUNT(*)                                                 AS total,
      SUM(CASE WHEN pp.risk_band = 'critical' THEN 1 ELSE 0 END) AS premium,
      COALESCE(SUM(pp.readmission_exposure_usd), 0)            AS refund_usd
    FROM app.open_atrisk oa
    JOIN app.patient_position pp ON pp.patient_id = oa.patient_id
    WHERE pp.patient_lat IS NOT NULL
      AND pp.patient_lng IS NOT NULL
      AND pp.home_metro IS NOT NULL
    GROUP BY pp.home_metro
    ORDER BY refund_usd DESC
  `);
  return rowsOf(res).map((r) => ({
    city: String(r.city),
    country: String(r.country ?? 'US'),
    lat: num(r.lat) ?? 0,
    lng: num(r.lng) ?? 0,
    total: num(r.total) ?? 0,
    premium: num(r.premium) ?? 0,
    refund_usd: num(r.refund_usd) ?? 0,
  }));
}

/**
 * Assign an intervention to a patient from the queue — writes an approved
 * care_action (reuses the transactional helper the agent uses), pulling the
 * predicted risk reduction + provider from the recommendation when present.
 */
export async function assignIntervention(
  db: AppDb,
  args: {
    patientId: string;
    intervention: InterventionType;
    notes: string | null;
    userEmail: string;
  },
): Promise<{ actionId: string }> {
  const recRes = await db.execute(sql`
    SELECT recommended_provider_id, predicted_risk_reduction
    FROM app.intervention_recommendations
    WHERE patient_id = ${args.patientId}
    LIMIT 1
  `);
  const rec = rowsOf(recRes)[0] ?? {};
  return recordCareAction(db, {
    patientId: args.patientId,
    interventionType: args.intervention,
    providerId: (rec.recommended_provider_id as string | null) ?? null,
    draftedNote: args.notes ?? 'Intervention assigned from the care-coordination queue.',
    predictedRiskReduction: num(rec.predicted_risk_reduction) ?? 0,
    userEmail: args.userEmail,
  });
}
