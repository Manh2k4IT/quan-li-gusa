import { isErpPaused, takeErpStats } from '@/lib/erp-client';
import { refreshErpReports } from '@/lib/erp';
import { getErpSyncTimes, syncErpDeletions, syncErpDoctype, type ErpDoctype } from '@/lib/erp-mirror';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const ERP_JOB_INTERVAL_MS = MINUTE_MS;

const SCHEDULE: Array<{ doctype: ErpDoctype; everyMs: number }> = [
  { doctype: 'Sales Order', everyMs: 5 * MINUTE_MS },
  { doctype: 'Sales Invoice', everyMs: 5 * MINUTE_MS },
  { doctype: 'Customer', everyMs: 15 * MINUTE_MS },
  { doctype: 'Purchase Invoice', everyMs: 15 * MINUTE_MS },
  { doctype: 'Supplier', everyMs: 30 * MINUTE_MS },
  { doctype: 'Item', everyMs: 30 * MINUTE_MS },
  { doctype: 'Bin', everyMs: 30 * MINUTE_MS },
  { doctype: 'Address', everyMs: 30 * MINUTE_MS },
];
const DELETIONS_EVERY_MS = 15 * MINUTE_MS;
// Full copies run at night (Vietnam time); a server that was off at night catches up after two days.
const NIGHT_HOURS = [1, 2, 3, 4];
const FULL_AGAIN_AFTER_MS = 20 * HOUR_MS;
const FULL_OVERDUE_MS = 48 * HOUR_MS;
const STATS_EVERY_MS = 15 * MINUTE_MS;
const MANUAL_REFRESH_EVERY_MS = MINUTE_MS;

type JobState = { running: boolean; attempts: Map<string, number>; statsAt: number; manual: Promise<void> | null; manualAt: number };
const holder = globalThis as unknown as { erpJobState?: JobState };
const state = (holder.erpJobState ??= { running: false, attempts: new Map(), statsAt: Date.now(), manual: null, manualAt: 0 });

const vietnamHour = () => new Date(Date.now() + 7 * HOUR_MS).getUTCHours();
const report = (what: string) => (error: unknown) => console.warn(`ERP sync failed (${what}):`, error instanceof Error ? error.message : error);

// Runs whatever is due, one request after another. Called every minute by the server's background timer.
export async function runErpJobs() {
  if (state.running) return;
  state.running = true;
  try {
    const times = await getErpSyncTimes();
    // Failed attempts count too, so a doctype ERP refuses is not asked for every minute.
    const isDue = (key: string, everyMs: number) => Date.now() - Math.max(times.get(key)?.lastSyncAt?.getTime() ?? 0, state.attempts.get(key) ?? 0) >= everyMs;

    for (const { doctype, everyMs } of SCHEDULE) {
      if (isErpPaused()) return;
      if (!isDue(doctype, everyMs)) continue;
      const lastFull = times.get(doctype)?.lastFullAt?.getTime() ?? 0;
      const fullAge = Date.now() - lastFull;
      const full = fullAge > FULL_OVERDUE_MS || (fullAge > FULL_AGAIN_AFTER_MS && NIGHT_HOURS.includes(vietnamHour()));
      state.attempts.set(doctype, Date.now());
      await syncErpDoctype(doctype, full).catch(report(doctype));
    }

    if (isErpPaused()) return;
    if (isDue('Deleted Document', DELETIONS_EVERY_MS)) {
      state.attempts.set('Deleted Document', Date.now());
      await syncErpDeletions().catch(report('deletions'));
    }
    await refreshErpReports();
  } catch (error) {
    report('jobs')(error);
  } finally {
    state.running = false;
    if (Date.now() - state.statsAt >= STATS_EVERY_MS) {
      const minutes = Math.round((Date.now() - state.statsAt) / MINUTE_MS);
      state.statsAt = Date.now();
      const { requests, failures, skipped, totalMs } = takeErpStats();
      console.info(`ERP usage, last ${minutes} min: ${requests} requests, ${failures} failed, ${skipped} skipped, ${requests ? Math.round(totalMs / requests) : 0} ms average`);
    }
  }
}

// The "Tải lại" button: fetches new orders and invoices at most once a minute for the whole company.
export function refreshErpSalesNow(): Promise<void> {
  if (state.manual) return state.manual;
  if (isErpPaused() || Date.now() - state.manualAt < MANUAL_REFRESH_EVERY_MS) return Promise.resolve();
  state.manualAt = Date.now();
  state.manual = (async () => {
    await syncErpDoctype('Sales Order').catch(report('Sales Order'));
    if (!isErpPaused()) await syncErpDoctype('Sales Invoice').catch(report('Sales Invoice'));
  })().finally(() => { state.manual = null; });
  return state.manual;
}
