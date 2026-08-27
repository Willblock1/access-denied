/**
 * REST helpers for the care-coordination queue (patients / risk / interventions).
 * Only `fetch` calls live here; the shapes live in `shared/types.ts`.
 */
import { okOrThrow } from './api';
import type {
  ActivityEvent,
  CityBucket,
  Decision,
  ReturnDetail,
  ReturnRow,
  ReturnStatus,
  ReturnsSummary,
} from '@/shared/types';

export async function fetchActivity(limit = 20): Promise<ActivityEvent[]> {
  const res = await okOrThrow(
    await fetch(`/api/activity/recent?limit=${limit}`),
    '/api/activity/recent',
  );
  return res.json();
}

export async function fetchReturns(
  filters: {
    status?: ReturnStatus;
    condition?: string;
    sort?: 'risk' | 'exposure' | 'gaps';
  } = {},
): Promise<ReturnRow[]> {
  const qs = new URLSearchParams();
  if (filters.status) qs.set('status', filters.status);
  if (filters.condition) qs.set('condition', filters.condition);
  if (filters.sort) qs.set('sort', filters.sort);
  const res = await okOrThrow(await fetch(`/api/returns?${qs}`), '/api/returns');
  return res.json();
}

export async function fetchReturn(id: string): Promise<ReturnDetail> {
  const res = await okOrThrow(
    await fetch(`/api/returns/${encodeURIComponent(id)}`),
    `/api/returns/${id}`,
  );
  return res.json();
}

export async function fetchReturnsSummary(): Promise<ReturnsSummary> {
  const res = await okOrThrow(
    await fetch('/api/returns/summary'),
    '/api/returns/summary',
  );
  return res.json();
}

export async function fetchCityBreakdown(
  filters: { status?: ReturnStatus; lot?: string } = {},
): Promise<CityBucket[]> {
  const qs = new URLSearchParams();
  if (filters.status) qs.set('status', filters.status);
  const res = await okOrThrow(
    await fetch(`/api/returns/by-city?${qs}`),
    '/api/returns/by-city',
  );
  return res.json();
}

/** Assign an intervention to a patient (writes an approved care_action). */
export async function decideReturn(
  id: string,
  decision: Decision,
  notes?: string,
): Promise<void> {
  await okOrThrow(
    await fetch(`/api/returns/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, notes }),
    }),
    `/api/returns/${id}/decide`,
  );
}
