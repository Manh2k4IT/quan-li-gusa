import { isErpOverload, isErpPaused } from '@/lib/erp-client';
import { prisma } from '@/lib/prisma';

// Saved results of ERP reports. A saved result is always shown at once, however old, while one refresh
// runs behind it; only a report never fetched before makes the user wait for ERP.
const RETRY_AFTER_OUTAGE_MS = 60_000;
// ERP refused or could not run this particular report; asking again soon gives the same answer.
const RETRY_AFTER_REFUSAL_MS = 60 * 60_000;

type Snapshot = { value: unknown; fetchedAt: number };
type SnapshotState = { saved: Map<string, Snapshot>; running: Map<string, Promise<unknown>>; failed: Map<string, { at: number; error: unknown }> };

const holder = globalThis as unknown as { erpSnapshotState?: SnapshotState };
const state = (holder.erpSnapshotState ??= { saved: new Map(), running: new Map(), failed: new Map() });

function refresh<T>(key: string, load: () => Promise<T>): Promise<T> {
  const running = state.running.get(key);
  if (running) return running as Promise<T>;

  const request = load()
    .then(async (value) => {
      const fetchedAt = new Date();
      state.saved.set(key, { value, fetchedAt: fetchedAt.getTime() });
      state.failed.delete(key);
      const data = { value: JSON.stringify(value), fetchedAt };
      await prisma.erpSnapshot.upsert({ where: { key }, create: { key, ...data }, update: data });
      return value;
    })
    .catch((error) => {
      state.failed.set(key, { at: Date.now(), error });
      throw error;
    })
    .finally(() => state.running.delete(key));
  state.running.set(key, request);
  return request;
}

async function findSaved(key: string) {
  const inMemory = state.saved.get(key);
  if (inMemory) return inMemory;
  const row = await prisma.erpSnapshot.findUnique({ where: { key } });
  if (!row) return null;
  const snapshot = { value: JSON.parse(row.value) as unknown, fetchedAt: row.fetchedAt.getTime() };
  state.saved.set(key, snapshot);
  return snapshot;
}

export async function readErpSnapshot<T>(key: string, maxAgeMs: number, load: () => Promise<T>): Promise<T> {
  const saved = await findSaved(key);
  if (saved && Date.now() - saved.fetchedAt < maxAgeMs) return saved.value as T;

  const failure = state.failed.get(key);
  const failedRecently = failure !== undefined && Date.now() - failure.at < (isErpOverload(failure.error) ? RETRY_AFTER_OUTAGE_MS : RETRY_AFTER_REFUSAL_MS);
  if (saved) {
    if (!failedRecently && !isErpPaused()) refresh(key, load).catch((error) => console.warn('ERP report refresh failed:', key, error instanceof Error ? error.message : error));
    return saved.value as T;
  }
  if (failedRecently) throw failure.error;
  return refresh(key, load);
}
