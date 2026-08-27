/**
 * Patient detail slide-over. Shows the live risk position, the model's ranked
 * intervention recommendation, and the care-action activity timeline — and lets
 * the coordinator assign an intervention (writes a care_action, then triggers a
 * queue refetch via onMutated).
 */
import { useEffect, useState } from 'react';
import { X, Stethoscope, Activity as ActivityIcon, Sparkles } from 'lucide-react';
import { fetchReturn, decideReturn } from '@/lib/returns';
import type { Decision, ReturnDetail } from '@/shared/types';
import { INTERVENTION_LABEL, RiskBandBadge, riskToneClass } from './ReturnsTable';

const compactUsd = (n: number | null) =>
  n === null ? '—' : '$' + Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 });

const INTERVENTIONS: Decision[] = [
  'followup_call',
  'med_reconciliation',
  'home_health_referral',
];

type Props = {
  id: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMutated: () => void;
};

export function ReturnDrawer({ id, open, onOpenChange, onMutated }: Props) {
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<Decision | null>(null);

  useEffect(() => {
    if (!open || !id) return;
    let alive = true;
    setLoading(true);
    setDetail(null);
    setError(null);
    fetchReturn(id)
      .then((d) => alive && setDetail(d))
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [id, open]);

  async function assign(intervention: Decision) {
    if (!id) return;
    setAssigning(intervention);
    try {
      await decideReturn(id, intervention);
      onMutated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAssigning(null);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/30"
        onClick={() => onOpenChange(false)}
        aria-hidden
      />
      <div className="relative h-full w-full max-w-md bg-card border-l border-border shadow-xl overflow-y-auto">
        <div className="sticky top-0 bg-card border-b border-border px-5 py-3 flex items-center justify-between">
          <div className="min-w-0">
            <div className="font-mono text-sm font-semibold">{id}</div>
            {detail?.primaryCondition && (
              <div className="text-xs text-muted-foreground">
                {detail.primaryCondition}
              </div>
            )}
          </div>
          <button
            onClick={() => onOpenChange(false)}
            className="rounded-full p-1.5 hover:bg-muted text-muted-foreground"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        {loading && (
          <div className="px-5 py-8 text-sm text-muted-foreground">Loading…</div>
        )}
        {error && (
          <div className="m-5 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {detail && (
          <div className="px-5 py-4 space-y-6">
            {/* Risk position */}
            <section>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground mb-2">
                <Stethoscope className="size-3.5" /> Risk position
              </div>
              <div className="flex items-center gap-3 mb-3">
                <div
                  className={`display text-3xl font-semibold ${riskToneClass(detail.readmissionRiskScore)}`}
                >
                  {detail.readmissionRiskScore === null
                    ? '—'
                    : (detail.readmissionRiskScore * 100).toFixed(0) + '%'}
                </div>
                <div className="text-xs text-muted-foreground">readmission risk</div>
                <RiskBandBadge band={detail.riskBand} />
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                <Stat label="Days since d/c" value={detail.daysSinceDischarge ?? '—'} />
                <Stat label="Open care gaps" value={detail.openGapCount ?? '—'} />
                <Stat label="Exposure" value={compactUsd(detail.readmissionExposureUsd)} />
                <Stat label="Payer" value={detail.payer ?? '—'} />
                <Stat
                  label="Follow-up gap"
                  value={detail.hasOpenFollowup ? 'open' : 'closed'}
                />
                <Stat
                  label="Med recon gap"
                  value={detail.hasOpenMedRecon ? 'open' : 'closed'}
                />
              </dl>
              {detail.clinicalSummary && (
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                  {detail.clinicalSummary}
                </p>
              )}
            </section>

            {/* Intervention recommendation */}
            <section>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground mb-2">
                <Sparkles className="size-3.5" /> Recommended intervention
              </div>
              {detail.recommendedIntervention ? (
                <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 mb-3">
                  <div className="text-sm font-semibold text-primary">
                    {INTERVENTION_LABEL[detail.recommendedIntervention]}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {detail.predictedRiskReduction !== null &&
                      `−${(detail.predictedRiskReduction * 100).toFixed(0)}% risk`}
                    {detail.predictedNetValueUsd !== null &&
                      ` · ${compactUsd(detail.predictedNetValueUsd)} net value`}
                    {detail.recommendedProviderId && ` · ${detail.recommendedProviderId}`}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground mb-3">
                  No model recommendation for this patient yet.
                </div>
              )}
              {detail.interventionRanking.length > 0 && (
                <ul className="space-y-1.5">
                  {detail.interventionRanking.map((o, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between text-sm border-b border-border/60 pb-1.5 last:border-0"
                    >
                      <span>
                        {INTERVENTION_LABEL[o.intervention as Decision] ?? o.intervention}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        −{(o.predictedRiskReduction * 100).toFixed(0)}% ·{' '}
                        {compactUsd(o.predictedNetValueUsd)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Activity timeline */}
            <section>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground mb-2">
                <ActivityIcon className="size-3.5" /> Activity
              </div>
              {detail.activity.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  No care actions recorded yet.
                </div>
              ) : (
                <ul className="space-y-2">
                  {detail.activity.map((a, i) => (
                    <li key={i} className="text-sm">
                      <div className="flex items-center gap-2">
                        <span className="font-medium capitalize">{a.action}</span>
                        {a.interventionType && (
                          <span className="text-xs text-muted-foreground">
                            {INTERVENTION_LABEL[a.interventionType as Decision] ??
                              a.interventionType}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {a.by} · {new Date(a.at).toLocaleString()}
                      </div>
                      {a.notes && (
                        <div className="text-xs text-muted-foreground mt-0.5">{a.notes}</div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Assign */}
            <section className="pt-2 border-t border-border">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground mb-2">
                Assign intervention
              </div>
              <div className="grid grid-cols-1 gap-2">
                {INTERVENTIONS.map((iv) => (
                  <button
                    key={iv}
                    disabled={assigning !== null}
                    onClick={() => assign(iv)}
                    className={`w-full rounded-lg border px-3 py-2 text-sm text-left transition-colors disabled:opacity-50 ${
                      detail.recommendedIntervention === iv
                        ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15'
                        : 'border-border hover:bg-muted'
                    }`}
                  >
                    {assigning === iv ? 'Assigning…' : INTERVENTION_LABEL[iv]}
                    {detail.recommendedIntervention === iv && (
                      <span className="ml-2 text-[10px] uppercase tracking-wider">
                        recommended
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{value}</dd>
    </>
  );
}
