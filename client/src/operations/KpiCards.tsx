/**
 * KPI tiles for the care-coordination queue: at-risk patients, open care gaps,
 * readmission exposure $, and care actions taken.
 */
import { AlertTriangle, ClipboardList, DollarSign, CheckCircle2 } from 'lucide-react';
import type { ReturnsSummary } from '@/shared/types';
import { usePulseOnChange } from '@/lib/usePulseOnChange';

const compactUsd = (n: number) =>
  '$' + Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 });

function Tile({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  tone?: 'danger' | 'default';
}) {
  const pulse = usePulseOnChange(String(value));
  return (
    <div
      className={`rounded-xl border border-border bg-card px-4 py-3 ${
        pulse ? 'animate-pulse-row' : ''
      }`}
    >
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        <span
          className={
            tone === 'danger' ? 'text-[var(--severity-danger)]' : 'text-muted-foreground'
          }
        >
          {icon}
        </span>
        {label}
      </div>
      <div className="mt-1 display text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

export function KpiCards({ summary }: { summary: ReturnsSummary | null }) {
  const s = summary ?? { atRiskCount: 0, openGaps: 0, exposureUsd: 0, actionsTaken: 0 };
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <Tile
        label="At-risk patients"
        value={s.atRiskCount.toLocaleString()}
        icon={<AlertTriangle className="size-3.5" />}
        tone="danger"
      />
      <Tile
        label="Open care gaps"
        value={s.openGaps.toLocaleString()}
        icon={<ClipboardList className="size-3.5" />}
      />
      <Tile
        label="Readmission exposure"
        value={compactUsd(s.exposureUsd)}
        icon={<DollarSign className="size-3.5" />}
      />
      <Tile
        label="Care actions taken"
        value={s.actionsTaken.toLocaleString()}
        icon={<CheckCircle2 className="size-3.5" />}
      />
    </div>
  );
}
