import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { MindooDBAppAgentToolError } from "mindoodb-app-sdk";
import { describe, expect, it, vi } from "vitest";

import { createEnergyAgentTools, type EnergyAgentDeps, type EnergyView } from "@/features/agent/energyAgentTools";
import type { ProxyAnswer } from "@/services/energyApi";

// Real answers of the Energy-Charts API v2 for 2026-11-28 (CC BY 4.0, energy-charts.info).
const fixture = (name: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/tests/fixtures", name), "utf8"));
const power = fixture("public_power-de-2026-11-28.json");
const price = fixture("price-de-lu-2026-11-28.json");

/** 2026-11-29 14:00 in Berlin. */
const NOW = Date.parse("2026-11-29T13:00:00Z");

function answer(raw: typeof power, start: string, end: string): ProxyAnswer {
  return {
    endpoint: raw.endpoint,
    country: raw.country,
    biddingZone: raw.bidding_zone,
    timeZone: raw.timezone,
    start,
    end,
    unit: raw.unit,
    intervalMinutes: raw.interval_minutes,
    series: raw.series,
    data: raw.data,
    fetchedAt: "2026-11-29T12:55:00.000Z",
    stale: false,
    missingDays: [],
    license: raw.license,
    source: "Energy-Charts.info (Fraunhofer ISE)",
  };
}

function setup() {
  let view: EnergyView = { country: "de", range: { start: "2026-11-29", end: "2026-11-29" } };
  const fetchPower = vi.fn(async (_country: string, range: { start: string; end: string }) => answer(power, range.start, range.end));
  const fetchPrices = vi.fn(async (_zone: string, range: { start: string; end: string }) => answer(price, range.start, range.end));
  const deps: EnergyAgentDeps = {
    view: () => view,
    onScreen: () => null,
    show: async (next) => {
      view = next;
    },
    fetchPower,
    fetchPrices,
    now: () => NOW,
  };
  const tools = Object.fromEntries(createEnergyAgentTools(deps).map((tool) => [tool.name, tool]));
  const run = (name: string, input: Record<string, unknown> = {}) =>
    tools[name]!.execute(input) as Promise<Record<string, unknown>>;
  return { run, fetchPower, fetchPrices, view: () => view };
}

describe("energy agent tools", () => {
  it("answers 'how much solar yesterday' in one call", async () => {
    const { run, fetchPower } = setup();
    const result = await run("mix_get", { start: "yesterday", sources: ["solar"] });
    expect(fetchPower).toHaveBeenCalledWith("de", { start: "2026-11-28", end: "2026-11-28" });
    const sources = result.sources as { id: string; energyGWh: number; peakAt: string }[];
    expect(sources.map((source) => source.id)).toEqual(["solar"]);
    expect(sources[0]!.energyGWh).toBeCloseTo(76.47, 1);
    expect(result.renewableSharePercent).toBeGreaterThan(40);
    expect(result.trade).toBe("net export");
    expect(result.source).toContain("CC BY 4.0");
    expect(result.timeline).toBeUndefined();
  });

  it("adds a filtered hourly timeline and the API's own series on request", async () => {
    const { run } = setup();
    const result = await run("mix_get", { start: "2026-11-28", sources: ["wind"], resolution: "hour", detail: true });
    const timeline = result.timeline as { start: string; gw: Record<string, number> }[];
    expect(timeline).toHaveLength(24);
    expect(Object.keys(timeline[0]!.gw)).toEqual(["wind"]);
    expect((result.series as { id: string }[]).map((series) => series.id).sort()).toEqual(["wind_offshore", "wind_onshore"]);
  });

  it("resolves months and refuses what Energy-Charts cannot have", async () => {
    const { run, fetchPower } = setup();
    await run("mix_get", { start: "2026-10" });
    expect(fetchPower).toHaveBeenLastCalledWith("de", { start: "2026-10-01", end: "2026-10-31" });
    await expect(run("mix_get", { start: "2014-05-01" })).rejects.toBeInstanceOf(MindooDBAppAgentToolError);
    await expect(run("mix_get", { start: "tomorrow" })).rejects.toThrow(/no data after/);
    await expect(run("mix_get", { start: "2026-09-01", end: "2026-11-01" })).rejects.toThrow(/31 days/);
    await expect(run("mix_get", { start: "last_30_days", resolution: "hour" })).rejects.toThrow(/at most 7 days/);
    await expect(run("mix_get", { country: "xx" })).rejects.toThrow(/Unknown country/);
    await expect(run("mix_get", { sources: ["sun"] })).rejects.toThrow(/Unknown sources/);
  });

  it("treats agents' placeholder values as not set", async () => {
    const { run, fetchPower } = setup();
    await run("mix_get", { start: "", end: "", sources: [], country: "" });
    expect(fetchPower).toHaveBeenCalledWith("de", { start: "2026-11-29", end: "2026-11-29" });
  });

  it("finds the cheapest hours, also for tomorrow", async () => {
    const { run, fetchPrices } = setup();
    const result = await run("price_get", { start: "tomorrow", cheapestHours: 2 });
    expect(fetchPrices).toHaveBeenCalledWith("DE-LU", { start: "2026-11-30", end: "2026-11-30" });
    const cheapest = result.cheapestHours as { eurPerMWh: number; ctPerKWh: number }[];
    expect(cheapest).toHaveLength(2);
    expect(cheapest[0]!.eurPerMWh).toBeLessThanOrEqual(cheapest[1]!.eurPerMWh);
    expect(cheapest[0]!.ctPerKWh).toBeCloseTo(cheapest[0]!.eurPerMWh / 10, 2);
    expect(result.averageEurPerMWh).toBeGreaterThan(0);
  });

  it("knows where Energy-Charts has no prices", async () => {
    const { run } = setup();
    await expect(run("price_get", { country: "uk" })).rejects.toThrow(/no day-ahead prices/);
  });

  it("switches the view and reports it in the context", async () => {
    const { run, view } = setup();
    await run("view_show", { country: "fr", start: "last_7_days" });
    expect(view()).toEqual({ country: "fr", range: { start: "2026-11-23", end: "2026-11-29" } });
    const context = await run("get_context");
    expect(context.view).toMatchObject({ country: "fr", countryName: "France" });
    expect(context.todayInCountry).toBe("2026-11-29");
  });
});
