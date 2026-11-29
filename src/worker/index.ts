/**
 * The Worker behind `app-energy.mindoodb.com`.
 *
 * Static files (the app, `haven-app.json`, the hosted bundle) are served by the assets
 * layer before this code runs; wrangler.jsonc sends only `/api/*` here
 * (`run_worker_first`). The proxy itself and why it exists: `energyProxy.ts`. Day blocks
 * are stored in the KV namespace bound as `ENERGY_DATA`.
 */
import { handleEnergyApiRequest, type DayBlock, type DayStore } from "./energyProxy";

interface KvNamespace {
  get(key: string, type: "json"): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

interface WorkerEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  ENERGY_DATA: KvNamespace;
}

interface WorkerContext {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: WorkerContext): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }
    const store: DayStore = {
      get: async (key) => ((await env.ENERGY_DATA.get(key, "json")) as DayBlock | null) ?? null,
      put: (key, block) => env.ENERGY_DATA.put(key, JSON.stringify(block)),
    };
    return handleEnergyApiRequest(request, {
      fetch: (input, init) => fetch(input, init),
      store,
      waitUntil: (promise) => ctx.waitUntil(promise),
    });
  },
};
