import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { bucketRows, dailyEnergy, pricePoints, summarizeMix, summarizePrices } from "@/domain/mix";

// Real answers of the Energy-Charts API v2 for 2026-11-28 (CC BY 4.0, energy-charts.info).
const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(process.cwd(), "src/tests/fixtures", name), "utf8"));
const power = fixture("public_power-de-2026-11-28.json");
const price = fixture("price-de-lu-2026-11-28.json");

describe("summarizeMix", () => {
  const summary = summarizeMix(power.data, power.interval_minutes);

  it("turns 15-minute MW values into GWh", () => {
    expect(summary.intervals).toBe(96);
    const solar = summary.groups.find((group) => group.id === "solar")!;
    expect(solar.energyGWh).toBeCloseTo(76.47, 1);
    const wind = summary.groups.find((group) => group.id === "wind")!;
    expect(wind.energyGWh).toBeCloseTo(486.69 + 160.42, 0);
    expect(summary.loadGWh).toBeCloseTo(1364.69, 1);
  });

  it("shares add up to 100 % and match Energy-Charts' renewable share", () => {
    const shares = summary.groups.reduce((sum, group) => sum + group.sharePercent, 0);
    expect(shares).toBeGreaterThan(99.5);
    expect(shares).toBeLessThan(100.5);
    const apiShare =
      power.data.reduce((sum: number, row: { values: Record<string, number> }) => sum + row.values.renewable_share_of_generation, 0) /
      power.data.length;
    expect(Math.abs(summary.renewableSharePercent! - apiShare)).toBeLessThan(2.5);
  });

  it("finds the solar peak around noon and reports net exports as negative", () => {
    const solar = summary.series.find((entry) => entry.id === "solar")!;
    expect(solar.peak!.timestamp.slice(11, 13)).toMatch(/1[0-4]/);
    expect(summary.netImportGWh).toBeLessThan(0);
  });

  it("buckets by local hour and day", () => {
    const hourly = bucketRows(power.data, "hour");
    expect(hourly).toHaveLength(24);
    expect(hourly[1]!.timestamp).toBe("2026-11-28T01:00:00+01:00");
    expect(dailyEnergy(power.data, 15)).toHaveLength(1);
  });
});

describe("summarizePrices", () => {
  const summary = summarizePrices(pricePoints(price.data));

  it("reports average, extremes and the cheapest hours", () => {
    expect(summary.count).toBe(96);
    expect(summary.min!.price).toBeLessThanOrEqual(summary.average!);
    expect(summary.max!.price).toBeGreaterThanOrEqual(summary.average!);
    expect(summary.cheapestHours).toHaveLength(3);
    expect(summary.cheapestHours[0]!.price).toBeLessThanOrEqual(summary.cheapestHours[1]!.price);
    expect(summary.mostExpensiveHours[0]!.price).toBeGreaterThanOrEqual(summary.mostExpensiveHours[1]!.price);
  });

  it("copes with no data", () => {
    expect(summarizePrices([])).toMatchObject({ count: 0, average: null });
  });
});
