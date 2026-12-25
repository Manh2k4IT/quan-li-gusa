import { ErpUnavailableError, listErpRows, type ErpRow } from '@/lib/erp-client';
import { prisma } from '@/lib/prisma';

// Copies ERP documents into the app's database. Normally only documents changed since the last sync are
// asked for; a full pass (first run, then nightly) also catches renames and anything missed.
const PAGE_SIZE = 2000;
const MAX_PAGES = 500;
const WRITE_CHUNK = 500;
// Looks back this far so documents saved while the previous sync was running are not missed.
const OVERLAP_MS = 10 * 60_000;
const FAILED_SYNC_COOLDOWN_MS = 60_000;

type DoctypeConfig = {
  fields: string[];
  // Child rows come joined to their parent, because the API user may not read child tables directly.
  child?: { table: string; fields: string[] };
  filters?: unknown[][];
  // Small lists whose rows can change without a newer timestamp are simply copied whole.
  alwaysFull?: boolean;
};

const DOCTYPES = {
  Customer: { fields: ['customer_name', 'customer_group', 'email_id', 'mobile_no', 'customer_type', 'creation'] },
  Address: {
    fields: ['address_line1', 'address_line2', 'city', 'state', 'phone', 'is_primary_address'],
    child: { table: 'Dynamic Link', fields: ['link_name'] },
    filters: [['Dynamic Link', 'link_doctype', '=', 'Customer']],
  },
  Item: { fields: ['item_code', 'item_name', 'item_group', 'stock_uom', 'standard_rate', 'is_stock_item', 'creation'] },
  Supplier: { fields: ['supplier_name', 'supplier_type', 'supplier_group', 'mobile_no', 'disabled', 'on_hold', 'creation'] },
  'Purchase Invoice': { fields: ['supplier', 'posting_date', 'base_grand_total', 'outstanding_amount', 'is_return', 'docstatus'], alwaysFull: true },
  Bin: { fields: ['item_code', 'actual_qty', 'warehouse'], alwaysFull: true },
  'Sales Order': {
    fields: ['customer', 'customer_name', 'grand_total', 'transaction_date', 'branch', 'status', 'docstatus'],
    child: { table: 'Sales Order Item', fields: ['item_code', 'item_name', 'item_group', 'qty', 'uom', 'stock_uom', 'warehouse'] },
  },
  'Sales Invoice': {
    fields: ['customer', 'customer_name', 'customer_group', 'grand_total', 'posting_date', 'branch', 'cost_center', 'debit_to', 'status', 'docstatus'],
    child: { table: 'Sales Invoice Item', fields: ['item_code', 'item_name', 'item_group', 'qty', 'stock_qty', 'uom', 'stock_uom', 'amount', 'base_amount', 'base_net_amount', 'warehouse', 'cost_center'] },
  },
} satisfies Record<string, DoctypeConfig>;

export type ErpDoctype = keyof typeof DOCTYPES;
export type ErpDoc = ErpRow & { name: string; modified: string; rows?: ErpRow[] };

const DELETED = 'Deleted Document';

type MirrorState = {
  documents: Map<string, { byName: Map<string, ErpDoc>; list: ErpDoc[] | null }>;
  loading: Map<string, Promise<void>>;
  versions: Map<string, number>;
  derived: Map<string, { stamp: string; value: unknown }>;
  syncing: Map<string, Promise<void>>;
  failed: Map<string, { at: number; error: unknown }>;
};

// Shared through globalThis: the background job and the route handlers may load this module separately.
const holder = globalThis as unknown as { erpMirrorState?: MirrorState };
const state = (holder.erpMirrorState ??= {
  documents: new Map(), loading: new Map(), versions: new Map(), derived: new Map(), syncing: new Map(), failed: new Map(),
});

const chunk = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

// ERP timestamps carry no zone; shifting one only needs both sides treated the same way.
function shiftErpTime(value: string, ms: number) {
  const time = Date.parse(`${value.slice(0, 19).replace(' ', 'T')}Z`);
  return Number.isNaN(time) ? '' : new Date(time + ms).toISOString().slice(0, 19).replace('T', ' ');
}

// Yields complete documents page by page, so a full copy never holds everything in memory at once.
async function* fetchDocuments(doctype: ErpDoctype, since: string): AsyncGenerator<ErpDoc[]> {
  const config: DoctypeConfig = DOCTYPES[doctype];
  const childFields = config.child?.fields ?? [];
  const fields = ['name', 'modified', ...config.fields, ...childFields.map((field) => `\`tab${config.child!.table}\`.${field} as child__${field}`)];
  const filters = [...(config.filters ?? []), ...(since ? [[doctype, 'modified', '>=', since]] : [])];
  // Names do not move while paging, unlike timestamps, so no document slips between two pages.
  const orderBy = `\`tab${doctype}\`.name asc${config.child ? `, \`tab${config.child.table}\`.idx asc, \`tab${config.child.table}\`.name asc` : ''}`;

  let current = null as ErpDoc | null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await listErpRows(doctype, { fields, filters, orderBy, limit: PAGE_SIZE, start: page * PAGE_SIZE });
    const complete: ErpDoc[] = [];
    for (const row of rows) {
      const name = String(row.name ?? '');
      if (!name) continue;
      if (current?.name !== name) {
        if (current) complete.push(current);
        current = { name, modified: String(row.modified ?? '') };
        for (const field of config.fields) current[field] = row[field];
        if (config.child) current.rows = [];
      }
      if (config.child && childFields.some((field) => row[`child__${field}`] != null)) {
        current.rows!.push(Object.fromEntries(childFields.map((field) => [field, row[`child__${field}`]])));
      }
    }
    // The last document of a full page may continue on the next one.
    const isLastPage = rows.length < PAGE_SIZE;
    if (isLastPage && current) complete.push(current);
    if (complete.length) yield complete;
    if (isLastPage) return;
  }
  throw new Error(`ERP ${doctype} list is longer than expected`);
}

async function store(doctype: string, documents: ErpDoc[]) {
  let changed = 0;
  for (const part of chunk(documents, WRITE_CHUNK)) {
    const json = JSON.stringify(part.map((document) => ({ n: document.name, m: document.modified, d: JSON.stringify(document) })));
    changed += await prisma.$executeRaw`
      INSERT INTO "ErpDocument" ("doctype", "name", "modified", "data")
      SELECT ${doctype}, json_extract(value, '$.n'), json_extract(value, '$.m'), json_extract(value, '$.d') FROM json_each(${json}) WHERE true
      ON CONFLICT ("doctype", "name") DO UPDATE SET "modified" = excluded."modified", "data" = excluded."data"
      WHERE excluded."data" <> "ErpDocument"."data"`;
  }
  return changed;
}

async function remove(doctype: string, names: string[]) {
  let removed = 0;
  for (const part of chunk(names, WRITE_CHUNK)) {
    removed += (await prisma.erpDocument.deleteMany({ where: { doctype, name: { in: part } } })).count;
  }
  return removed;
}

// Item names, warehouses and the like repeat tens of thousands of times; keep one copy of each text.
function parseDocuments(texts: string[]) {
  const seen = new Map<string, string>();
  return texts.map((text) => JSON.parse(text, (_, value) => {
    if (typeof value !== 'string') return value;
    const known = seen.get(value);
    if (known !== undefined) return known;
    seen.set(value, value);
    return value;
  }) as ErpDoc);
}

function applyToMemory(doctype: string, saved: ErpDoc[], removed: string[]) {
  const loaded = state.documents.get(doctype);
  if (loaded) {
    for (const document of saved) loaded.byName.set(document.name, document);
    for (const name of removed) loaded.byName.delete(name);
    loaded.list = null;
  }
  state.versions.set(doctype, (state.versions.get(doctype) ?? 0) + 1);
}

async function runSync(doctype: ErpDoctype, full: boolean) {
  const known = await prisma.erpSyncState.findUnique({ where: { doctype } });
  const config: DoctypeConfig = DOCTYPES[doctype];
  const isFull = full || Boolean(config.alwaysFull) || !known?.lastFullAt || !known.cursor;

  // Taken before a full copy, so anything saved during the copy is asked for again next time.
  const newest = isFull ? String((await listErpRows(doctype, { fields: ['modified'], orderBy: 'modified desc', limit: 1 }))[0]?.modified ?? '') : '';
  const present = new Set<string>();
  let cursor = isFull ? newest : known!.cursor;
  for await (const documents of fetchDocuments(doctype, isFull ? '' : shiftErpTime(known!.cursor, -OVERLAP_MS))) {
    if (await store(doctype, documents)) applyToMemory(doctype, documents, []);
    for (const { name, modified } of documents) {
      present.add(name);
      if (!isFull && modified > cursor) cursor = modified;
    }
  }

  if (isFull) {
    const existing = await prisma.erpDocument.findMany({ where: { doctype }, select: { name: true } });
    const gone = existing.map((item) => item.name).filter((name) => !present.has(name));
    // A sudden loss of most documents means a permission or ERP problem, not a real clean-up.
    if (existing.length > 100 && gone.length > existing.length / 2) {
      throw new Error(`ERP returned only ${present.size} of ${existing.length} ${doctype} documents; keeping the copy`);
    }
    if (await remove(doctype, gone)) applyToMemory(doctype, [], gone);
  }

  const now = new Date();
  const update = { cursor, lastSyncAt: now, lastError: '', ...(isFull ? { lastFullAt: now } : {}) };
  await prisma.erpSyncState.upsert({ where: { doctype }, create: { doctype, ...update }, update });
}

// One sync per doctype at a time; simultaneous callers share it.
function shareSync(key: string, run: () => Promise<void>): Promise<void> {
  const running = state.syncing.get(key);
  if (running) return running;
  const sync = run()
    .then(() => { state.failed.delete(key); })
    .catch(async (error) => {
      state.failed.set(key, { at: Date.now(), error });
      const lastError = `${new Date().toISOString()} ${error instanceof Error ? error.message : String(error)}`;
      await prisma.erpSyncState.updateMany({ where: { doctype: key }, data: { lastError } }).catch(() => undefined);
      throw error;
    })
    .finally(() => state.syncing.delete(key));
  state.syncing.set(key, sync);
  return sync;
}

export function syncErpDoctype(doctype: ErpDoctype, full = false) {
  return shareSync(doctype, () => runSync(doctype, full));
}

// Removes copies of documents deleted in ERP, which a "changed since" request cannot show.
export function syncErpDeletions() {
  return shareSync(DELETED, async () => {
    const known = await prisma.erpSyncState.findUnique({ where: { doctype: DELETED } });
    let cursor = known?.cursor ?? '';
    if (!cursor) {
      // Older deletions cannot matter: the first full copy only contains documents that still exist.
      const oldestCopy = await prisma.erpSyncState.findMany({ where: { doctype: { in: Object.keys(DOCTYPES) }, cursor: { not: '' } }, select: { cursor: true } });
      cursor = oldestCopy.map((item) => item.cursor).sort()[0] ?? '';
      if (!cursor) return;
    }

    const since = shiftErpTime(cursor, -OVERLAP_MS);
    const filters = [['creation', '>=', since], ['deleted_doctype', 'in', Object.keys(DOCTYPES)]];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const rows = await listErpRows(DELETED, { fields: ['deleted_doctype', 'deleted_name', 'creation'], filters, orderBy: 'creation asc, name asc', limit: PAGE_SIZE, start: page * PAGE_SIZE });
      const deletedAt = new Map<string, Map<string, string>>();
      for (const row of rows) {
        const doctype = String(row.deleted_doctype);
        if (!deletedAt.has(doctype)) deletedAt.set(doctype, new Map());
        deletedAt.get(doctype)!.set(String(row.deleted_name), String(row.creation));
        if (String(row.creation) > cursor) cursor = String(row.creation);
      }
      for (const [doctype, times] of deletedAt) {
        const copies = await prisma.erpDocument.findMany({ where: { doctype, name: { in: [...times.keys()] } }, select: { name: true, modified: true } });
        // A document created again under the same name after the deletion stays.
        const names = copies.filter((copy) => copy.modified <= times.get(copy.name)!).map((copy) => copy.name);
        if (await remove(doctype, names)) applyToMemory(doctype, [], names);
      }
      if (rows.length < PAGE_SIZE) break;
    }

    const update = { cursor, lastSyncAt: new Date(), lastError: '' };
    await prisma.erpSyncState.upsert({ where: { doctype: DELETED }, create: { doctype: DELETED, ...update }, update });
  });
}

async function loadIntoMemory(doctype: ErpDoctype) {
  const synced = await prisma.erpSyncState.findUnique({ where: { doctype }, select: { lastFullAt: true } });
  if (!synced?.lastFullAt) {
    // Nothing copied yet: wait for the first copy, but do not ask again right after a failure.
    const failure = state.failed.get(doctype);
    if (failure && Date.now() - failure.at < FAILED_SYNC_COOLDOWN_MS) throw failure.error;
    await syncErpDoctype(doctype, true);
  }

  for (;;) {
    const version = state.versions.get(doctype) ?? 0;
    const saved = await prisma.erpDocument.findMany({ where: { doctype }, select: { data: true } });
    // Read again if a sync changed the table meanwhile.
    if (version !== (state.versions.get(doctype) ?? 0)) continue;
    const documents = parseDocuments(saved.map((item) => item.data));
    state.documents.set(doctype, { byName: new Map(documents.map((document) => [document.name, document])), list: null });
    return;
  }
}

// All copied documents of a doctype, newest change first. The same array is returned until something changes.
export async function getErpDocuments(doctype: ErpDoctype): Promise<ErpDoc[]> {
  if (!state.documents.has(doctype)) {
    let loading = state.loading.get(doctype);
    if (!loading) {
      loading = loadIntoMemory(doctype).finally(() => state.loading.delete(doctype));
      state.loading.set(doctype, loading);
    }
    await loading;
  }
  const loaded = state.documents.get(doctype)!;
  loaded.list ??= [...loaded.byName.values()].sort((first, second) => (first.modified < second.modified ? 1 : first.modified > second.modified ? -1 : 0));
  return loaded.list;
}

// Keeps a computed result until one of the doctypes it was computed from changes.
export async function deriveFromErp<T>(key: string, doctypes: ErpDoctype[], compute: (...documents: ErpDoc[][]) => T): Promise<T> {
  const documents: ErpDoc[][] = [];
  for (const doctype of doctypes) documents.push(await getErpDocuments(doctype));
  const stamp = doctypes.map((doctype) => state.versions.get(doctype) ?? 0).join('.');
  const cached = state.derived.get(key);
  if (cached?.stamp === stamp) return cached.value as T;

  const value = compute(...documents);
  state.derived.delete(key);
  state.derived.set(key, { stamp, value });
  if (state.derived.size > 60) state.derived.delete(state.derived.keys().next().value!);
  return value;
}

export async function getErpSyncTimes() {
  const rows = await prisma.erpSyncState.findMany();
  return new Map(rows.map((row) => [row.doctype, row]));
}

// When sales figures were last confirmed with ERP; null before the first copy.
export async function getErpSalesSyncedAt(): Promise<Date | null> {
  const times = await getErpSyncTimes();
  const orders = times.get('Sales Order')?.lastSyncAt;
  const invoices = times.get('Sales Invoice')?.lastSyncAt;
  return orders && invoices ? (orders < invoices ? orders : invoices) : null;
}

// For jobs that store or send a final figure: refuse to work from an outdated copy.
export async function requireFreshErpOrders(maxAgeMs = 30 * 60_000) {
  const syncedAt = (await getErpSyncTimes()).get('Sales Order')?.lastSyncAt;
  if (!syncedAt || Date.now() - syncedAt.getTime() > maxAgeMs) throw new ErpUnavailableError('Dữ liệu đơn hàng ERP chưa được cập nhật gần đây');
}
