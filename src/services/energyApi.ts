/**
 * Reading the app's own `/api/*` proxy (see `src/worker/energyProxy.ts`).
 *
 * Where the proxy is: inside Haven the app runs from Haven's hosted-bundle origin, not
 * from its own, so it asks `publicUrl` from `haven-app.json` (allowlisted there as
 * `https://app-energy.mindoodb.com/api/*`). `vite dev` serves the same proxy on its own
 * origin; `VITE_ENERGY_API_BASE` overrides both, for a local Worker.
 *
 * Answers are kept in memory for a minute, so switching views back and forth does not
 * ask again; the proxy holds the real cache.
 *
 * @module services/energyApi
 */
import appDefinition from "../../public/haven-app.json";
import type { ProxyAnswer } from "@/worker/energyProxy";

export type { ProxyAnswer };

const MEMORY_MS = 60_000;

export function apiBase(): URL {
  const override = import.meta.env.VITE_ENERGY_API_BASE as string | undefined;
  if (override) return new URL(override, window.location.href);
  if (import.meta.env.DEV) return new URL("/api/", window.location.href);
  return new URL("api/", appDefinition.publicUrl);
}

export class EnergyApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "EnergyApiError";
  }
}

const memory = new Map<string, { at: number; answer: Promise<ProxyAnswer> }>();

async function load(url: URL, fetchImpl: typeof fetch): Promise<ProxyAnswer> {
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), { headers: { Accept: "application/json" } });
  } catch (error) {
    throw new EnergyApiError(error instanceof Error ? error.message : String(error), 0);
  }
  const body = (await response.json().catch(() => null)) as (ProxyAnswer & { error?: string }) | null;
  if (!response.ok || !body) {
    throw new EnergyApiError(body?.error ?? `HTTP ${response.status}`, response.status);
  }
  return body;
}

function cached(url: URL, fetchImpl: typeof fetch) {
  const key = url.toString();
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < MEMORY_MS) return hit.answer;
  const answer = load(url, fetchImpl);
  memory.set(key, { at: Date.now(), answer });
  answer.catch(() => memory.delete(key));
  return answer;
}

export interface RangeQuery {
  start: string;
  end: string;
}

export function fetchPublicPower(country: string, range: RangeQuery, fetchImpl: typeof fetch = fetch) {
  const url = new URL("public_power", apiBase());
  url.searchParams.set("country", country);
  url.searchParams.set("start", range.start);
  url.searchParams.set("end", range.end);
  return cached(url, fetchImpl);
}

export function fetchPrices(biddingZone: string, range: RangeQuery, fetchImpl: typeof fetch = fetch) {
  const url = new URL("price", apiBase());
  url.searchParams.set("bzn", biddingZone);
  url.searchParams.set("start", range.start);
  url.searchParams.set("end", range.end);
  return cached(url, fetchImpl);
}

/** For tests. */
export function clearEnergyApiMemory() {
  memory.clear();
}
