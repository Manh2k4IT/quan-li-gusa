// The only way out to ERP. It caps how many requests run at once, gives up on slow ones, and stops
// calling for a while when ERP keeps failing, so a struggling ERP is left alone to recover.
const MAX_CONCURRENT = 4;
const MAX_CONCURRENT_REPORTS = 1;
const REQUEST_TIMEOUT_MS = 30_000;
const REPORT_TIMEOUT_MS = 90_000;
const FAILURES_BEFORE_PAUSE = 5;
// Each failed trial after a pause makes the next pause longer.
const PAUSES_MS = [60_000, 2 * 60_000, 5 * 60_000, 15 * 60_000];
const LOGIN_RETRY_MS = 60_000;

export class ErpUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErpUnavailableError';
  }
}

export class ErpHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(`${message} (${status})`);
    this.name = 'ErpHttpError';
  }
}

// True when ERP is down or overloaded, as opposed to refusing or failing one particular request.
export function isErpOverload(error: unknown) {
  return error instanceof ErpUnavailableError || (error instanceof ErpHttpError && [429, 502, 503, 504].includes(error.status));
}

type Lane = { active: number; limit: number; waiting: Array<() => void> };
type ClientState = {
  lanes: { normal: Lane; report: Lane };
  failures: number;
  pauses: number;
  pausedUntil: number;
  trialRunning: boolean;
  stats: { requests: number; failures: number; skipped: number; totalMs: number };
  cookie: string;
  login: Promise<boolean> | null;
  loginFailedAt: number;
};

// Kept on globalThis because route handlers and instrumentation can load separate copies of this module.
const holder = globalThis as unknown as { erpClientState?: ClientState };
const state = (holder.erpClientState ??= {
  lanes: {
    normal: { active: 0, limit: MAX_CONCURRENT, waiting: [] },
    report: { active: 0, limit: MAX_CONCURRENT_REPORTS, waiting: [] },
  },
  failures: 0,
  pauses: 0,
  pausedUntil: 0,
  trialRunning: false,
  stats: { requests: 0, failures: 0, skipped: 0, totalMs: 0 },
  cookie: cleanEnvValue(process.env.ERP_COOKIE || process.env.ERP_SESSION_COOKIE),
  login: null,
  loginFailedAt: 0,
});

export function cleanEnvValue(value: string | undefined) {
  return (value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2');
}

export function getErpBaseUrl() {
  return (cleanEnvValue(process.env.ERP_API_URL || process.env.ERP_BASE_URL) || 'https://gusaz.com').replace(/\/$/, '');
}

export function isErpPaused() {
  return state.pausedUntil > Date.now();
}

// Request counts since the last call, for the periodic log line.
export function takeErpStats() {
  const stats = state.stats;
  state.stats = { requests: 0, failures: 0, skipped: 0, totalMs: 0 };
  return stats;
}

async function enterLane(lane: Lane) {
  if (lane.active < lane.limit) {
    lane.active += 1;
    return;
  }
  // The finishing request hands its place over, so `active` does not change here.
  await new Promise<void>((resolve) => lane.waiting.push(resolve));
}

function leaveLane(lane: Lane) {
  const next = lane.waiting.shift();
  if (next) next();
  else lane.active -= 1;
}

function recordSuccess() {
  if (state.pauses) console.info('ERP is answering again.');
  state.failures = 0;
  state.pauses = 0;
  state.pausedUntil = 0;
}

function recordFailure(reason: string, wasTrial: boolean, retryAfterMs = 0) {
  state.stats.failures += 1;
  state.failures += 1;
  // Requests already running when the pause began must not lengthen it.
  if (isErpPaused()) return;
  if (!wasTrial && !retryAfterMs && state.failures < FAILURES_BEFORE_PAUSE) return;

  const pause = Math.max(PAUSES_MS[Math.min(state.pauses, PAUSES_MS.length - 1)], Math.min(retryAfterMs, 60 * 60_000));
  state.pauses += 1;
  state.pausedUntil = Date.now() + pause;
  console.warn(`ERP calls paused for ${Math.round(pause / 1000)}s after ${state.failures} failure(s): ${reason}`);
}

async function send(path: string, init: RequestInit, isReport: boolean) {
  const lane = isReport ? state.lanes.report : state.lanes.normal;
  await enterLane(lane);
  let isTrial = false;
  try {
    // After a pause, one request tests ERP; the others fail at once until it succeeds.
    if (isErpPaused() || state.trialRunning) {
      state.stats.skipped += 1;
      throw new ErpUnavailableError('ERP đang lỗi, tạm ngưng gọi để ERP phục hồi');
    }
    isTrial = state.pauses > 0;
    if (isTrial) state.trialRunning = true;

    const startedAt = Date.now();
    state.stats.requests += 1;
    let response: Response;
    let body: string;
    try {
      response = await fetch(`${getErpBaseUrl()}${path}`, {
        ...init,
        headers: { ...getErpHeaders(), ...(init.headers as Record<string, string> | undefined) },
        cache: 'no-store',
        signal: AbortSignal.timeout(isReport ? REPORT_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
      });
      // Read the body here so a slow download also counts against the limits.
      body = await response.text();
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      recordFailure(timedOut ? 'timeout' : 'network error', isTrial);
      throw new ErpUnavailableError(timedOut ? 'ERP phản hồi quá chậm (timeout)' : 'Không kết nối được ERP');
    } finally {
      state.stats.totalMs += Date.now() - startedAt;
    }

    if (response.status >= 500 || response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after'));
      recordFailure(`HTTP ${response.status}`, isTrial, Number.isFinite(retryAfter) ? retryAfter * 1000 : 0);
    } else {
      recordSuccess();
    }
    return { status: response.status, ok: response.ok, headers: response.headers, body };
  } finally {
    if (isTrial) state.trialRunning = false;
    leaveLane(lane);
  }
}

function getErpHeaders() {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  const apiKey = cleanEnvValue(process.env.ERP_API_KEY);
  const apiSecret = cleanEnvValue(process.env.ERP_API_SECRET);
  const apiToken = cleanEnvValue(process.env.ERP_API_TOKEN);
  const csrfToken = cleanEnvValue(process.env.ERP_CSRF_TOKEN || process.env.ERP_CSRF);

  if (apiKey && apiSecret) {
    headers.Authorization = `token ${apiKey}:${apiSecret}`;
    headers['X-Frappe-Authorization'] = headers.Authorization;
  } else if (apiToken) {
    headers.Authorization = `Bearer ${apiToken}`;
  }
  if (state.cookie) headers.Cookie = state.cookie;
  if (csrfToken) headers['X-Frappe-CSRF-Token'] = csrfToken;
  return headers;
}

// Signs in with ERP_USERNAME/ERP_PASSWORD when they are set. Simultaneous callers share one login.
function refreshErpSession(): Promise<boolean> {
  const usr = cleanEnvValue(process.env.ERP_USERNAME);
  const pwd = cleanEnvValue(process.env.ERP_PASSWORD);
  if (!usr || !pwd || Date.now() - state.loginFailedAt < LOGIN_RETRY_MS) return Promise.resolve(false);

  state.login ??= (async () => {
    try {
      const response = await send('/api/method/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ usr, pwd }).toString(),
        redirect: 'manual',
      }, false);
      const cookie = response.headers.getSetCookie().map((item) => item.split(';')[0].trim()).filter(Boolean).join('; ');
      if (response.ok && cookie) {
        state.cookie = cookie;
        return true;
      }
    } catch {
      // Treated as a failed login below.
    }
    state.loginFailedAt = Date.now();
    return false;
  })().finally(() => { state.login = null; });
  return state.login;
}

async function request<T>(path: string, init: RequestInit, isReport: boolean, label: string): Promise<T> {
  let response = await send(path, init, isReport);
  if ((response.status === 401 || response.status === 403) && await refreshErpSession()) {
    response = await send(path, init, isReport);
  }
  if (!response.ok) throw new ErpHttpError(`ERP request failed for ${label}`, response.status);
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new ErpHttpError(`ERP sent an unreadable answer for ${label}`, response.status);
  }
}

export type ErpRow = Record<string, unknown>;

export async function listErpRows(doctype: string, options: { fields: string[]; filters?: unknown[][]; orderBy?: string; limit: number; start?: number }): Promise<ErpRow[]> {
  const query = new URLSearchParams({ fields: JSON.stringify(options.fields), limit_page_length: String(options.limit), limit_start: String(options.start ?? 0) });
  if (options.filters?.length) query.set('filters', JSON.stringify(options.filters));
  if (options.orderBy) query.set('order_by', options.orderBy);
  const payload = await request<{ data?: ErpRow[] }>(`/api/resource/${encodeURIComponent(doctype)}?${query}`, {}, false, doctype);
  // Never read a malformed answer as "no documents".
  if (!Array.isArray(payload.data)) throw new ErpHttpError(`ERP sent no list for ${doctype}`, 200);
  return payload.data;
}

export async function runErpReport<T>(reportName: string, filters: Record<string, unknown>): Promise<T> {
  const payload = await request<{ message?: T }>('/api/method/frappe.desk.query_report.run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ report_name: reportName, filters: JSON.stringify(filters), ignore_prepared_report: 'true' }).toString(),
  }, true, reportName);
  if (!payload.message) throw new ErpHttpError(`ERP sent no result for ${reportName}`, 200);
  return payload.message;
}
