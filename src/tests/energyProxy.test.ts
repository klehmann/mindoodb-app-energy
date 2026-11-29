import { describe, expect, it, vi } from "vitest";

import { createMemoryStore, handleEnergyApiRequest, type ProxyAnswer } from "@/worker/energyProxy";

/** 2026-11-29 14:00 in Berlin. */
const NOW = Date.parse("2026-11-29T13:00:00Z");

function row(day: string, hour: number, values: Record<string, number>) {
  return { timestamp: `${day}T${String(hour).padStart(2, "0")}:00:00+01:00`, values };
}

/** A fake Energy-Charts that answers each day with two rows and records the requests. */
function fakeApi(status = 200) {
  const calls: URL[] = [];
  const fetchImpl = vi.fn(async (raw: string) => {
    const url = new URL(raw);
    calls.push(url);
    if (status !== 200) return new Response("busy", { status });
    const start = url.searchParams.get("start")!;
    const end = url.searchParams.get("end")!;
    const data = [];
    for (let day = start; day <= end; day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
      data.push(row(day, 0, { solar: 0 }), row(day, 12, { solar: 1000 }));
    }
    return new Response(
      JSON.stringify({ unit: "MW", interval_minutes: 15, series: [{ id: "solar", name: "Solar" }], data, license: "CC BY 4.0" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  return { calls, fetch: fetchImpl as unknown as typeof fetch };
}

async function get(path: string, deps: Parameters<typeof handleEnergyApiRequest>[1]) {
  const response = await handleEnergyApiRequest(new Request(`https://app-energy.mindoodb.com${path}`), deps);
  return { response, body: (await response.json()) as ProxyAnswer & { error?: string } };
}

describe("Energy-Charts proxy", () => {
  it("fetches a gap with one request and serves it from day blocks afterwards", async () => {
    const api = fakeApi();
    const store = createMemoryStore();
    const deps = { fetch: api.fetch, store, now: () => NOW };

    const first = await get("/api/public_power?country=de&start=2026-11-01&end=2026-11-28", deps);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.pathname).toBe("/v2/public_power");
    expect(first.body.data).toHaveLength(56);
    expect(store.size()).toBe(28);

    // A closed range is never fetched again, whatever the clock says.
    const later = { ...deps, now: () => NOW + 3 * 86_400_000 };
    await get("/api/public_power?country=de&start=2026-11-10&end=2026-11-20", later);
    expect(api.calls).toHaveLength(1);
  });

  it("refreshes today at most every 15 minutes", async () => {
    const api = fakeApi();
    let now = NOW;
    const deps = { fetch: api.fetch, store: createMemoryStore(), now: () => now };
    await get("/api/public_power?country=de", deps);
    now += 14 * 60_000;
    await get("/api/public_power?country=de", deps);
    expect(api.calls).toHaveLength(1);
    now += 2 * 60_000;
    await get("/api/public_power?country=de", deps);
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]!.searchParams.get("start")).toBe("2026-11-29");
  });

  it("only fetches the days that are missing or due", async () => {
    const api = fakeApi();
    let now = NOW;
    const deps = { fetch: api.fetch, store: createMemoryStore(), now: () => now };
    await get("/api/public_power?country=de&start=2026-11-20&end=2026-11-22", deps);
    now += 60 * 60_000;
    await get("/api/public_power?country=de&start=2026-11-18&end=2026-11-29", deps);
    // 18–19 are new, 20–22 stored and closed, 23–27 new, 28–29 due again.
    expect(api.calls.map((url) => `${url.searchParams.get("start")}..${url.searchParams.get("end")}`)).toEqual([
      "2026-11-20..2026-11-22",
      "2026-11-18..2026-11-19",
      "2026-11-23..2026-11-29",
    ]);
  });

  it("never asks for days without data yet", async () => {
    const api = fakeApi();
    const deps = { fetch: api.fetch, store: createMemoryStore(), now: () => NOW };
    await get("/api/public_power?country=de&start=2026-11-29&end=2026-12-02", deps);
    expect(api.calls[0]!.searchParams.get("end")).toBe("2026-11-29");
    // Prices exist for tomorrow.
    await get("/api/price?bzn=DE-LU&start=2026-11-29&end=2026-12-02", deps);
    expect(api.calls[1]!.searchParams.get("end")).toBe("2026-11-30");
  });

  it("serves stored data when Energy-Charts refuses", async () => {
    const store = createMemoryStore();
    let now = NOW;
    await get("/api/public_power?country=de", { fetch: fakeApi().fetch, store, now: () => now });
    now += 20 * 60_000;
    const refused = fakeApi(429);
    const { response, body } = await get("/api/public_power?country=de", { fetch: refused.fetch, store, now: () => now });
    expect(refused.calls).toHaveLength(1);
    expect(response.status).toBe(200);
    expect(body.stale).toBe(true);
    expect(body.fetchedAt).toBe(new Date(NOW).toISOString());
    expect(body.data).toHaveLength(2);
  });

  it("answers 503 when nothing is stored and Energy-Charts refuses", async () => {
    const { response, body } = await get("/api/public_power?country=de", {
      fetch: fakeApi(503).fetch,
      store: createMemoryStore(),
      now: () => NOW,
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(body.missingDays).toEqual(["2026-11-29"]);
  });

  it("is not an open proxy", async () => {
    const deps = { fetch: fakeApi().fetch, store: createMemoryStore(), now: () => NOW };
    expect((await get("/api/signal?country=de", deps)).response.status).toBe(404);
    expect((await get("/api/public_power?country=de&url=x", deps)).response.status).toBe(400);
    expect((await get("/api/public_power?country=../x", deps)).response.status).toBe(400);
    expect((await get("/api/public_power?start=2026-10-01&end=2026-11-29", deps)).response.status).toBe(400);
    const post = await handleEnergyApiRequest(
      new Request("https://app-energy.mindoodb.com/api/price", { method: "POST" }),
      deps,
    );
    expect(post.status).toBe(405);
  });
});
