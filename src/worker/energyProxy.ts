/**
 * The `/api/*` proxy in front of the Energy-Charts API (Fraunhofer ISE).
 *
 * Why it exists: `api.energy-charts.info` answers every browser request with
 * `Access-Control-Allow-Origin: https://www.api.energy-charts.info`, so a page in Haven
 * (or on any other origin) cannot read it. The API also allows each client IP only about
 * two requests per minute and endpoint, and all users of this app reach it through the
 * same Worker. So the proxy keeps the load on Energy-Charts independent of the number of
 * users:
 *
 * - **Day blocks.** Every answer is stored per endpoint, region and calendar day (in the
 *   region's time zone) in a {@link DayStore}: Cloudflare KV in the Worker, a Map in
 *   `vite dev`. A request for any range is put together from those blocks.
 * - **Only on demand.** Nothing is fetched on a timer. A block is fetched when someone
 *   asks for it: a closed day (before yesterday) exactly once, yesterday, today and
 *   tomorrow at most every 15 minutes (the API's update interval).
 * - **One request per gap.** Missing days next to each other are fetched with a single
 *   range request and split into days, so a 30-day view costs one request, once.
 * - **Old data over no data.** When the API refuses (429, 5xx, network), the last stored
 *   block is served and the answer says `stale: true` with the time it was fetched.
 *
 * It is not an open proxy: two endpoints, known parameters, checked values, GET only.
 * Answers carry `Access-Control-Allow-Origin: *`: the data is public (CC BY 4.0) and no
 * request carries credentials.
 *
 * Only plain functions here: workerd treats every named export of the Worker's entry
 * module as an entrypoint, so the entry (`index.ts`) has a default export only.
 */
import { addDays, daysBetween, localDate, timeZoneFor } from "../domain/regions";

export const ENERGY_CHARTS_ORIGIN = "https://api.energy-charts.info";

/** Longest range one request may ask for, in days. */
export const MAX_RANGE_DAYS = 31;

/** Minimum time between two fetches of a block that can still change. */
export const REFRESH_SECONDS = 15 * 60;

/** A closed day that came back empty is asked again at most this often. */
const EMPTY_RETRY_SECONDS = 6 * 60 * 60;

type EndpointName = "public_power" | "price";

interface EndpointSpec {
  upstream: string;
  /** The parameter naming the region: `country` or `bzn`. */
  selector: "country" | "bzn";
  defaultSelector: string;
  /** Last day with data, relative to today in the region: 0 = today, 1 = tomorrow. */
  lastDayOffset: number;
}

const ENDPOINTS: Record<EndpointName, EndpointSpec> = {
  public_power: { upstream: "/v2/public_power", selector: "country", defaultSelector: "de", lastDayOffset: 0 },
  // Day-ahead prices for tomorrow are published around noon.
  price: { upstream: "/v2/price", selector: "bzn", defaultSelector: "DE-LU", lastDayOffset: 1 },
};

const SELECTOR_PATTERNS = { country: /^[a-z]{2,3}$/, bzn: /^[A-Za-z0-9()-]{2,24}$/ } as const;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface SeriesInfo {
  id: string;
  name: string;
  unit?: string;
}

export interface DataRow {
  /** Start of the interval, ISO 8601 with the region's offset (`2026-11-28T00:15:00+01:00`). */
  timestamp: string;
  values: Record<string, number | null>;
}

/** One stored day of one endpoint and region. */
export interface DayBlock {
  day: string;
  /** When it was fetched from Energy-Charts, epoch ms. */
  fetchedAt: number;
  unit: string | null;
  intervalMinutes: number | null;
  series: SeriesInfo[];
  data: DataRow[];
  license: string | null;
}

/** Where day blocks live: Cloudflare KV in the Worker, a Map in `vite dev` and tests. */
export interface DayStore {
  get(key: string): Promise<DayBlock | null>;
  put(key: string, block: DayBlock): Promise<void>;
}

export interface ProxyDeps {
  fetch: typeof fetch;
  store: DayStore;
  now?: () => number;
  /** Run work after the answer is sent (`ctx.waitUntil` in a Worker). */
  waitUntil?: (promise: Promise<unknown>) => void;
}

/** What `/api/<endpoint>` answers. */
export interface ProxyAnswer {
  endpoint: EndpointName;
  country: string | null;
  biddingZone: string | null;
  timeZone: string;
  start: string;
  end: string;
  unit: string | null;
  intervalMinutes: number | null;
  series: SeriesInfo[];
  data: DataRow[];
  /** Oldest fetch time among the days used, ISO 8601 UTC; null when there was nothing. */
  fetchedAt: string | null;
  /** True when Energy-Charts refused and older stored data was used for some day. */
  stale: boolean;
  /** Days that could not be loaded at all. */
  missingDays: string[];
  license: string | null;
  source: "Energy-Charts.info (Fraunhofer ISE)";
}

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...extra },
  });
}

interface ParsedRequest {
  name: EndpointName;
  spec: EndpointSpec;
  selector: string;
  timeZone: string;
  start: string;
  end: string;
  today: string;
}

/** The checked request, or an error answer. Without dates, it means today in the region. */
export function parseRequest(url: URL, nowMs: number): ParsedRequest | Response {
  const name = url.pathname.replace(/^.*\/api\//, "").replace(/\/+$/, "") as EndpointName;
  const spec = ENDPOINTS[name];
  if (!spec) return json(404, { error: "unknown endpoint", endpoints: Object.keys(ENDPOINTS) });
  const allowed = [spec.selector, "start", "end"];
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key)) return json(400, { error: `unknown parameter "${key}"`, parameters: allowed });
  }
  const selector = url.searchParams.get(spec.selector) ?? spec.defaultSelector;
  if (!SELECTOR_PATTERNS[spec.selector].test(selector)) return json(400, { error: `invalid ${spec.selector}` });
  const timeZone = timeZoneFor({ [spec.selector]: selector });
  const today = localDate(nowMs, timeZone);
  const start = url.searchParams.get("start") ?? today;
  const end = url.searchParams.get("end") ?? start;
  if (!DATE_PATTERN.test(start) || !DATE_PATTERN.test(end)) return json(400, { error: "start and end are dates YYYY-MM-DD" });
  if (end < start) return json(400, { error: "end is before start" });
  if (daysBetween(start, end).length > MAX_RANGE_DAYS) {
    return json(400, { error: `at most ${MAX_RANGE_DAYS} days per request` });
  }
  return { name, spec, selector, timeZone, start, end, today };
}

export function blockKey(name: EndpointName, selector: string, day: string) {
  return `v1/${name}/${selector}/${day}`;
}

/** Whether a stored block is good enough, or must be fetched (again). */
export function needsFetch(block: DayBlock | null, day: string, today: string, nowMs: number): boolean {
  if (!block) return true;
  const age = (nowMs - block.fetchedAt) / 1000;
  const closed = day < addDays(today, -1);
  if (closed) return block.data.length === 0 && age >= EMPTY_RETRY_SECONDS;
  return age >= REFRESH_SECONDS;
}

/** Contiguous runs of days, so each gap costs one upstream request. */
export function contiguousRuns(days: string[]): string[][] {
  const runs: string[][] = [];
  for (const day of [...days].sort()) {
    const run = runs.at(-1);
    if (run && addDays(run.at(-1)!, 1) === day) run.push(day);
    else runs.push([day]);
  }
  return runs;
}

interface UpstreamEnvelope {
  unit?: string;
  interval_minutes?: number;
  series?: SeriesInfo[];
  data?: DataRow[];
  license?: string;
}

class UpstreamError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Fetch `days` (contiguous) with one request and split the rows into day blocks. */
async function fetchRun(request: ParsedRequest, days: string[], deps: ProxyDeps, nowMs: number): Promise<DayBlock[]> {
  const url = new URL(request.spec.upstream, ENERGY_CHARTS_ORIGIN);
  url.searchParams.set(request.spec.selector, request.selector);
  url.searchParams.set("start", days[0]!);
  url.searchParams.set("end", days.at(-1)!);
  let answer: Response;
  try {
    answer = await deps.fetch(url.toString(), {
      headers: { Accept: "application/json", "User-Agent": "mindoodb-app-energy (+https://app-energy.mindoodb.com/)" },
    });
  } catch (error) {
    throw new UpstreamError(502, error instanceof Error ? error.message : String(error));
  }
  let envelope: UpstreamEnvelope = {};
  if (answer.status === 404) {
    // "No content available": a range without data yet (tomorrow's prices before noon).
    await answer.body?.cancel().catch(() => undefined);
  } else if (!answer.ok) {
    await answer.body?.cancel().catch(() => undefined);
    throw new UpstreamError(answer.status, `Energy-Charts answered ${answer.status}`);
  } else {
    envelope = (await answer.json()) as UpstreamEnvelope;
  }
  const byDay = new Map<string, DataRow[]>(days.map((day) => [day, []]));
  for (const row of envelope.data ?? []) {
    byDay.get(row.timestamp.slice(0, 10))?.push(row);
  }
  return days.map((day) => ({
    day,
    fetchedAt: nowMs,
    unit: envelope.unit ?? null,
    intervalMinutes: envelope.interval_minutes ?? null,
    series: envelope.series ?? [],
    data: byDay.get(day) ?? [],
    license: envelope.license ?? null,
  }));
}

/** Same-isolate requests for the same gap share one upstream fetch. */
const inFlight = new Map<string, Promise<DayBlock[]>>();

function fetchRunOnce(request: ParsedRequest, days: string[], deps: ProxyDeps, nowMs: number) {
  const key = `${request.name}/${request.selector}/${days[0]}/${days.at(-1)}`;
  let pending = inFlight.get(key);
  if (!pending) {
    pending = fetchRun(request, days, deps, nowMs).finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

/** Load a range from the store, fetching what is missing or due. */
export async function loadRange(request: ParsedRequest, deps: ProxyDeps): Promise<ProxyAnswer> {
  const nowMs = deps.now?.() ?? Date.now();
  const lastDay = addDays(request.today, request.spec.lastDayOffset);
  const days = daysBetween(request.start, request.end);
  const blocks = new Map<string, DayBlock | null>();
  await Promise.all(
    days.map(async (day) => {
      blocks.set(day, await deps.store.get(blockKey(request.name, request.selector, day)).catch(() => null));
    }),
  );

  // Days after the last day with data are never asked for: there is nothing yet.
  const due = days.filter((day) => day <= lastDay && needsFetch(blocks.get(day) ?? null, day, request.today, nowMs));
  let stale = false;
  const writes: Promise<unknown>[] = [];
  for (const run of contiguousRuns(due)) {
    try {
      for (const block of await fetchRunOnce(request, run, deps, nowMs)) {
        blocks.set(block.day, block);
        writes.push(deps.store.put(blockKey(request.name, request.selector, block.day), block).catch(() => undefined));
      }
    } catch {
      // Keep what is stored for these days; mark the answer as stale where there was any.
      if (run.some((day) => blocks.get(day))) stale = true;
    }
  }
  const allWrites = Promise.all(writes);
  if (deps.waitUntil) deps.waitUntil(allWrites);
  else await allWrites;

  const used = days.map((day) => blocks.get(day)).filter((block): block is DayBlock => Boolean(block));
  const missingDays = days.filter((day) => day <= lastDay && !blocks.get(day));
  const seriesById = new Map<string, SeriesInfo>();
  for (const block of used) for (const series of block.series) seriesById.set(series.id, series);
  const withMeta = used.find((block) => block.unit) ?? used[0];
  const oldest = used.length ? Math.min(...used.map((block) => block.fetchedAt)) : null;
  return {
    endpoint: request.name,
    country: request.spec.selector === "country" ? request.selector : null,
    biddingZone: request.spec.selector === "bzn" ? request.selector : null,
    timeZone: request.timeZone,
    start: request.start,
    end: request.end,
    unit: withMeta?.unit ?? null,
    intervalMinutes: withMeta?.intervalMinutes ?? null,
    series: [...seriesById.values()],
    data: used.flatMap((block) => block.data),
    fetchedAt: oldest === null ? null : new Date(oldest).toISOString(),
    stale,
    missingDays,
    license: withMeta?.license ?? null,
    source: "Energy-Charts.info (Fraunhofer ISE)",
  };
}

/** Answer one `/api/*` request. */
export async function handleEnergyApiRequest(request: Request, deps: ProxyDeps): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json(405, { error: "only GET" }, { Allow: "GET, HEAD, OPTIONS" });
  }
  const nowMs = deps.now?.() ?? Date.now();
  const parsed = parseRequest(new URL(request.url), nowMs);
  if (parsed instanceof Response) return parsed;
  const answer = await loadRange(parsed, deps);
  if (!answer.data.length && answer.missingDays.length) {
    return json(503, { ...answer, error: "Energy-Charts is not reachable right now and nothing is stored yet." }, {
      "Retry-After": "60",
      "Cache-Control": "no-store",
    });
  }
  const closed = parsed.end < addDays(parsed.today, -1);
  const maxAge = closed && !answer.stale ? 24 * 60 * 60 : 60;
  return json(200, answer, { "Cache-Control": `public, max-age=${maxAge}` });
}

/** An in-memory {@link DayStore} for `vite dev` and tests. */
export function createMemoryStore(): DayStore & { size(): number } {
  const entries = new Map<string, string>();
  return {
    async get(key) {
      const raw = entries.get(key);
      return raw ? (JSON.parse(raw) as DayBlock) : null;
    },
    async put(key, block) {
      entries.set(key, JSON.stringify(block));
    },
    size: () => entries.size,
  };
}
