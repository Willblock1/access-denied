/**
 * Types that cross the client/server boundary (Cedar Health care coordination).
 * Keep in sync with server/db/queries/returns.ts.
 *
 * The Operations page is a care-coordination queue: at-risk patients from the
 * governed lakehouse (mirrored into Lakebase), each with a model-ranked
 * intervention the coordinator can assign. The `/api/returns*` + `CityBucket`
 * names are retained from the template scaffold, but every shape here is the
 * Cedar domain (patients / readmission risk / interventions).
 */

/** Where a patient sits in the coordination queue. */
export type ReturnStatus = 'open' | 'assigned' | 'completed';

/** The intervention a coordinator assigns (also the model's recommendation). */
export type Decision = 'followup_call' | 'med_reconciliation' | 'home_health_referral';

export type RiskBand = 'critical' | 'elevated' | 'watch' | 'stable';

/** One row in the at-risk patient queue. */
export type ReturnRow = {
  id: string;
  patientId: string;
  primaryCondition: string | null;
  riskBand: RiskBand | string | null;
  readmissionRiskScore: number | null;
  daysSinceDischarge: number | null;
  openGapCount: number | null;
  hasOpenFollowup: boolean | null;
  hasOpenMedRecon: boolean | null;
  readmissionExposureUsd: number | null;
  homeMetro: string | null;
  recommendedIntervention: Decision | null;
  predictedRiskReduction: number | null;
  status: ReturnStatus;
  assignedIntervention: Decision | null;
};

/** A single ranked intervention option (from the ML recommendation). */
export type InterventionOption = {
  intervention: string;
  predictedRiskReduction: number;
  predictedNetValueUsd: number;
  providerId?: string;
};

/** One entry in a patient's care-action activity timeline. */
export type CareActivity = {
  at: string;
  by: string;
  action: string;
  notes?: string;
  interventionType?: string;
  status?: string;
};

/** Patient detail shown in the drawer. */
export type ReturnDetail = {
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
  riskBand: RiskBand | string | null;
  recommendedIntervention: Decision | null;
  recommendedProviderId: string | null;
  predictedRiskReduction: number | null;
  predictedNetValueUsd: number | null;
  interventionRanking: InterventionOption[];
  status: ReturnStatus;
  activity: CareActivity[];
};

/** KPI tiles for the queue header. */
export type ReturnsSummary = {
  atRiskCount: number;
  openGaps: number;
  exposureUsd: number;
  actionsTaken: number;
};

/**
 * Per-metro aggregation for the Operations bubble map. Field names are kept
 * from the template (`total` / `premium` / `refund_usd`) so CityMap renders
 * unchanged; semantics are Cedar: total = at-risk patients, premium = # of
 * critical-risk patients, refund_usd = readmission exposure $.
 */
export type CityBucket = {
  city: string;
  country: string;
  lat: number;
  lng: number;
  total: number;
  premium: number;
  refund_usd: number;
};

/**
 * Home-page "Recent activity" feed. The union keeps the template's `email`
 * variant so HomeView compiles unchanged, but the Cedar feed only emits
 * `audit` events derived from care_actions (`return_id` = patientId).
 */
export type ActivityEvent =
  | {
      kind: 'email';
      return_id: string;
      at: string;
      direction: 'outgoing' | 'incoming';
      from: string | null;
      to: string | null;
      subject: string;
      body: string;
    }
  | {
      kind: 'audit';
      return_id: string;
      at: string;
      by: string;
      action: string;
      notes: string | null;
      tool: string | null;
    };
