/**
 * The Operations page — the care coordinator's WRITE SURFACE.
 *
 * Renders the at-risk patient queue from Lakebase (live, writable) and stays in
 * sync with the agent via `dataMutated`: when the chat stream completes (e.g. the
 * agent's execute_care_action lands), the queue + KPIs refetch — so you watch the
 * assistant's write appear here (a patient flips open → assigned).
 */
import { useEffect, useMemo, useState } from 'react';
import { Sparkles, ArrowRight } from 'lucide-react';
import { fetchReturns, fetchReturnsSummary } from '@/lib/returns';
import { useSession } from '@/lib/api';
import { dataMutated } from '@/lib/events';
import { dockController } from '@/chat/dockController';
import type { ReturnRow, ReturnStatus, ReturnsSummary } from '@/shared/types';

import { CityMap } from './CityMap';
import { KpiCards } from './KpiCards';
import { ReturnsTable } from './ReturnsTable';
import { ReturnDrawer } from './ReturnDrawer';
import { IngestionFlow } from '@/architecture/IngestionFlow';

type SortKey = 'risk' | 'exposure' | 'gaps';

export function OperationsView() {
  const [filter, setFilter] = useState<ReturnStatus | 'all'>('open');
  const [sort, setSort] = useState<SortKey>('risk');
  const [search, setSearch] = useState('');

  const [rows, setRows] = useState<ReturnRow[]>([]);
  const [summary, setSummary] = useState<ReturnsSummary | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { config } = useSession();

  async function reload() {
    setLoading(true);
    try {
      const [list, sum] = await Promise.all([
        fetchReturns({ status: filter === 'all' ? undefined : filter, sort }),
        fetchReturnsSummary(),
      ]);
      setRows(list);
      setSummary(sum);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, sort]);

  useEffect(() => {
    return dataMutated.subscribe(() => {
      void reload();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, sort]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.patientId.toLowerCase().includes(q) ||
        (r.primaryCondition ?? '').toLowerCase().includes(q) ||
        (r.homeMetro ?? '').toLowerCase().includes(q),
    );
  }, [rows, search]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4 lg:items-end">
          <div className="flex flex-col gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground mb-2">
                Care coordination — patient queue
              </div>
              <h1 className="display text-4xl font-semibold tracking-tight text-foreground mb-2">
                Work the at-risk backlog.
              </h1>
            </div>
            <p className="text-muted-foreground max-w-2xl">
              Each row is a recently-discharged patient with rising readmission
              risk. Open one to see the model-ranked intervention, then assign a
              follow-up call, medication reconciliation, or home-health referral.
            </p>
            {config?.assistantScript?.[0] && (
              <button
                onClick={() => dockController.openAndSend(config.assistantScript[0].prompt)}
                className="w-full text-left rounded-xl border border-border bg-card hover:border-foreground/30 hover:shadow-sm px-5 py-4 transition-all flex items-center gap-4 group"
              >
                <div
                  className="size-10 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
                >
                  <Sparkles className="size-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                    Not sure where to start
                  </div>
                  <div className="text-sm font-medium text-foreground mt-0.5">
                    Ask the assistant why a patient is at risk
                  </div>
                </div>
                <ArrowRight className="size-4 text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
              </button>
            )}
          </div>
          <IngestionFlow />
        </div>

        <KpiCards summary={summary} />

        <CityMap status={filter} lot="" />

        <ReturnsTable
          rows={filteredRows}
          loading={loading}
          error={error}
          statusFilter={filter}
          onStatusFilter={setFilter}
          search={search}
          onSearch={setSearch}
          sort={sort}
          onSortChange={setSort}
          onSelect={setSelectedId}
        />
      </div>

      <ReturnDrawer
        id={selectedId}
        open={selectedId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        onMutated={() => {
          setSelectedId(null);
          void reload();
        }}
      />
    </div>
  );
}
