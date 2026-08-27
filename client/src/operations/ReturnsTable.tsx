/**
 * The at-risk patient queue. Status filter chips + search + sortable columns.
 * Click a row → opens the patient drawer. Rows whose status changed between
 * dataMutated refetches pulse briefly so the eye lands on what the agent (or a
 * coordinator) just assigned.
 */
import { Search } from 'lucide-react';
import { usePulseOnChange } from '@/lib/usePulseOnChange';
import type { Decision, ReturnRow, ReturnStatus } from '@/shared/types';

const STATUS_TABS: { value: ReturnStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'completed', label: 'Completed' },
];

export const INTERVENTION_LABEL: Record<Decision, string> = {
  followup_call: 'Follow-up call',
  med_reconciliation: 'Med reconciliation',
  home_health_referral: 'Home-health referral',
};

const compactUsd = (n: number | null) =>
  n === null ? '—' : '$' + Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 });

export function riskToneClass(score: number | null): string {
  if (score === null) return 'text-foreground';
  if (score >= 0.7) return 'text-[var(--severity-danger)]';
  if (score >= 0.4) return 'text-[var(--severity-warning)]';
  return 'text-foreground';
}

export function RiskBandBadge({ band }: { band: string | null }) {
  if (!band) return <span className="text-xs text-muted-foreground">—</span>;
  const tone =
    band === 'critical'
      ? 'bg-[var(--severity-danger)]/12 text-[var(--severity-danger)]'
      : band === 'elevated'
        ? 'bg-[var(--severity-warning)]/15 text-[var(--severity-warning)]'
        : 'bg-muted text-muted-foreground';
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${tone}`}
    >
      {band}
    </span>
  );
}

export function StatusPill({ status }: { status: ReturnStatus }) {
  const map: Record<ReturnStatus, string> = {
    open: 'bg-muted text-muted-foreground',
    assigned: 'bg-primary/15 text-primary',
    completed: 'bg-[var(--severity-success,#16794322)] text-foreground',
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${map[status]}`}>
      {status}
    </span>
  );
}

function SortHeader({
  label,
  active,
  onClick,
  align = 'left',
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  align?: 'left' | 'right';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 ${
        align === 'right' ? 'flex-row-reverse' : ''
      } ${active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'} transition-colors cursor-pointer`}
    >
      {label}
      <span className="text-[10px]" aria-hidden>
        {active ? '↓' : '↕'}
      </span>
    </button>
  );
}

type SortKey = 'risk' | 'exposure' | 'gaps';

type Props = {
  rows: ReturnRow[];
  loading: boolean;
  error: string | null;
  statusFilter: ReturnStatus | 'all';
  onStatusFilter: (s: ReturnStatus | 'all') => void;
  search: string;
  onSearch: (s: string) => void;
  sort: SortKey;
  onSortChange: (s: SortKey) => void;
  onSelect: (id: string) => void;
};

export function ReturnsTable({
  rows,
  loading,
  error,
  statusFilter,
  onStatusFilter,
  search,
  onSearch,
  sort,
  onSortChange,
  onSelect,
}: Props) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="tablist"
          aria-label="Status filter"
          className="relative inline-flex rounded-full border border-border bg-card p-0.5 text-sm"
        >
          {STATUS_TABS.map((s) => {
            const active = statusFilter === s.value;
            return (
              <button
                key={s.value}
                onClick={() => onStatusFilter(s.value)}
                aria-pressed={active}
                className={`relative z-10 rounded-full px-3 py-1 transition-colors duration-200 ${
                  active ? 'text-background' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {active && (
                  <span className="absolute inset-0 rounded-full bg-foreground" aria-hidden />
                )}
                <span className="relative">{s.label}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-sm flex-1 sm:flex-initial min-w-[180px]">
          <Search className="size-3.5 text-muted-foreground shrink-0" />
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search patient, condition…"
            className="bg-transparent outline-none w-full sm:w-56 placeholder:text-muted-foreground"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="relative rounded-xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2 font-semibold">Patient</th>
                <th className="text-left px-4 py-2 font-semibold">Condition</th>
                <th className="text-left px-4 py-2 font-semibold">Band</th>
                <th className="text-right px-4 py-2 font-semibold">
                  <SortHeader
                    label="Risk"
                    align="right"
                    active={sort === 'risk'}
                    onClick={() => onSortChange('risk')}
                  />
                </th>
                <th className="text-right px-4 py-2 font-semibold">Days d/c</th>
                <th className="text-right px-4 py-2 font-semibold">
                  <SortHeader
                    label="Gaps"
                    align="right"
                    active={sort === 'gaps'}
                    onClick={() => onSortChange('gaps')}
                  />
                </th>
                <th className="text-right px-4 py-2 font-semibold">
                  <SortHeader
                    label="Exposure"
                    align="right"
                    active={sort === 'exposure'}
                    onClick={() => onSortChange('exposure')}
                  />
                </th>
                <th className="text-left px-4 py-2 font-semibold">Recommended</th>
                <th className="text-left px-4 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                    Loading…
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                    No patients match the current filters.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <Row key={r.id} row={r} onSelect={onSelect} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Row({ row: r, onSelect }: { row: ReturnRow; onSelect: (id: string) => void }) {
  const statusPulse = usePulseOnChange(r.status);
  return (
    <tr
      onClick={() => onSelect(r.id)}
      className={`cursor-pointer border-t border-border hover:bg-muted/50 transition-colors ${
        statusPulse ? 'animate-pulse-row' : ''
      }`}
    >
      <td className="px-4 py-2">
        <div className="font-mono text-xs font-medium">{r.patientId}</div>
        {r.homeMetro && (
          <div className="text-[11px] text-muted-foreground">{r.homeMetro}</div>
        )}
      </td>
      <td className="px-4 py-2 text-muted-foreground">{r.primaryCondition ?? '—'}</td>
      <td className="px-4 py-2">
        <RiskBandBadge band={r.riskBand} />
      </td>
      <td className={`px-4 py-2 text-right font-semibold ${riskToneClass(r.readmissionRiskScore)}`}>
        {r.readmissionRiskScore === null
          ? '—'
          : (r.readmissionRiskScore * 100).toFixed(0) + '%'}
      </td>
      <td className="px-4 py-2 text-right tabular-nums">{r.daysSinceDischarge ?? '—'}</td>
      <td className="px-4 py-2 text-right tabular-nums">{r.openGapCount ?? '—'}</td>
      <td className="px-4 py-2 text-right font-mono">{compactUsd(r.readmissionExposureUsd)}</td>
      <td className="px-4 py-2 text-muted-foreground">
        {r.recommendedIntervention ? INTERVENTION_LABEL[r.recommendedIntervention] : '—'}
      </td>
      <td className="px-4 py-2">
        <StatusPill status={r.status} />
      </td>
    </tr>
  );
}
