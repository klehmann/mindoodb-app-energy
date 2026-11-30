import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { mindooTableOffers, mindooTableToMarkdown, mindooTableToTsv } from "@/domain/mindooTable";
import { pricePoints, summarizeMix, type SeriesRow, type SourceGroupId } from "@/domain/mix";
import { energyTable, localTimeText, mixTable, priceTable, type TableLabels } from "@/domain/tables";

// Real answers of the Energy-Charts API v2 for 2026-11-28 (CC BY 4.0, energy-charts.info).
const fixture = (name: string) => JSON.parse(readFileSync(resolve(process.cwd(), "src/tests/fixtures", name), "utf8"));
const power = fixture("public_power-de-2026-11-28.json");
const price = fixture("price-de-lu-2026-11-28.json");

const labels: TableLabels = {
  time: "Time",
  date: "Day",
  load: "Consumption",
  source: "Source",
  share: "Share (%)",
  title: "Mindoo Energy · Germany · Nov 28, 2026",
  sources: { coal: "Coal", hydro: "Hydro", gas: "Gas", nuclear: "Nuclear", other: "Other", biomass: "Biomass", wind: "Wind", solar: "Solar" },
};

describe("tables for other apps (mindoo.table@1)", () => {
  it("offers the mix hour by hour with numbers as numbers", () => {
    const groups: SourceGroupId[] = ["coal", "wind", "solar"];
    const table = mixTable(power.data as SeriesRow[], groups, labels);
    expect(table.$type).toBe("mindoo.table@1");
    expect(table.title).toBe(labels.title);
    expect(table.columns.map((column) => column.label)).toEqual(["Time", "Coal (GW)", "Wind (GW)", "Solar (GW)", "Consumption (GW)"]);
    expect(table.rows).toHaveLength(24);
    expect(table.rows[12]![0]).toBe("2026-11-28 12:00");
    expect(typeof table.rows[12]![3]).toBe("number");
    expect(table.rows[12]![3] as number).toBeGreaterThan(5);
  });

  it("switches to whole days beyond a week", () => {
    const rows: SeriesRow[] = [];
    for (let day = 1; day <= 10; day += 1) {
      rows.push({ timestamp: `2026-11-${String(day).padStart(2, "0")}T12:00:00+01:00`, values: { solar: 2000, load: 50000 } });
    }
    const table = mixTable(rows, ["solar"], labels);
    expect(table.columns[0]).toEqual({ key: "date", label: "Day", type: "date" });
    expect(table.rows[0]).toEqual(["2026-11-01", 2, 50]);
  });

  it("offers hourly prices in €/MWh and ct/kWh", () => {
    const table = priceTable(pricePoints(price.data as SeriesRow[]), labels);
    expect(table.rows).toHaveLength(24);
    const [time, eur, ct] = table.rows[0]!;
    expect(time).toBe("2026-11-28 00:00");
    expect(ct as number).toBeCloseTo((eur as number) / 10, 2);
  });

  it("offers energy by source, largest first", () => {
    const table = energyTable(summarizeMix(power.data as SeriesRow[], 15), labels);
    expect(table.rows[0]![0]).toBe("Wind");
    expect(table.rows.every((row, index) => index === 0 || (row[1] as number) <= (table.rows[index - 1]![1] as number))).toBe(true);
  });

  it("comes as JSON, tab-separated text and Markdown", () => {
    const table = energyTable(summarizeMix(power.data as SeriesRow[], 15), labels);
    const offers = mindooTableOffers(table);
    expect(offers.map((offer) => offer.type)).toEqual(["application/json", "text/plain", "text/markdown"]);
    expect(JSON.parse(offers[0]!.data)).toEqual(table);
    expect(mindooTableToTsv(table).split("\n")[0]).toBe("Source\tGWh\tShare (%)");
    expect(mindooTableToMarkdown(table).split("\n")[1]).toBe("| --- | ---: | ---: |");
  });

  it("keeps the region's local clock", () => {
    expect(localTimeText("2026-03-29T03:00:00+02:00")).toBe("2026-03-29 03:00");
  });
});
