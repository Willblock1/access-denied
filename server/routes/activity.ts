import type { Application, Request, Response } from 'express';
import { sql } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import type { AuditEntry } from '../db/schema.js';

/**
 * Unified activity feed — care-action assignments/approvals/completions.
 * Powers the home-page "Recent activity" list. Emits `audit`-kind events
 * (return_id = patientId) flattened from each care_action's audit_trail.
 */
export function registerActivityRoutes(
  app: Application,
  deps: { db: AppDb },
): void {
  const { db } = deps;

  app.get('/api/activity/recent', async (req: Request, res: Response) => {
    try {
      const limit = Math.min(Number(req.query.limit ?? 20) || 20, 100);
      const result = await db.execute(sql`
        SELECT patient_id, audit_trail, created_at
        FROM app.care_actions
        ORDER BY created_at DESC
        LIMIT ${limit}
      `);
      const rows =
        (result as { rows?: Record<string, unknown>[] }).rows ??
        (result as unknown as Record<string, unknown>[]);

      const events = [];
      for (const r of rows ?? []) {
        const patientId = String(r.patient_id);
        const trail = (r.audit_trail as AuditEntry[] | null) ?? [];
        for (const e of trail) {
          events.push({
            kind: 'audit' as const,
            return_id: patientId,
            at: e.at,
            by: e.by,
            action: e.action,
            notes: e.notes ?? null,
            tool: e.tool ?? null,
          });
        }
      }
      events.sort((a, b) => (a.at < b.at ? 1 : -1));
      res.json(events.slice(0, limit));
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });
}
