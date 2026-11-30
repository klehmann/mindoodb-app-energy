/**
 * The app's data tables as `mindoo.table@1`, for dragging into TeamGrid or any other
 * app that takes tables. They hold the same rows as the table views on screen, with
 * plain values: numbers as numbers (rounded as shown), days as ISO dates, times as
 * local "YYYY-MM-DD HH:mm" (the region's clock, as on screen).
 *
 * @module domain/tables
 */
import { createMindooTable, type MindooTable, type MindooTableColumn } from "./mindooTable";
import { bucketRows, centsPerKwh, groupPower, type MixSummary, type PricePoint, type SeriesRow, type SourceGroupId } from "./mix";

export interface TableLabels {
  time: string;
  date: string;
  load: string;
  source: string;
  share: string;
  title: string;
  sources: Record<SourceGroupId, string>;
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/** "2026-11-28T13:00:00+01:00" → "2026-11-28 13:00" (local time as in the timestamp). */
export function localTimeText(timestamp: string): string {
  return `${timestamp.slice(0, 10)} ${timestamp.slice(11, 16)}`;
}

function spanDays(rows: { timestamp: string }[]) {
  return rows.length ? (Date.parse(rows.at(-1)!.timestamp) - Date.parse(rows[0]!.timestamp)) / 86_400_000 : 0;
}

/** Generation by source: hourly averages in GW up to a week, daily averages beyond. */
export function mixTable(rows: SeriesRow[], groups: SourceGroupId[], labels: TableLabels): MindooTable {
  const daily = spanDays(rows) > 7;
  const buckets = bucketRows(rows, daily ? "day" : "hour");
  const columns: MindooTableColumn[] = [
    daily ? { key: "date", label: labels.date, type: "date" } : { key: "time", label: labels.time, type: "text" },
    ...groups.map((id) => ({ key: id, label: `${labels.sources[id]} (GW)`, type: "number" as const })),
    { key: "load", label: `${labels.load} (GW)`, type: "number" },
  ];
  return createMindooTable(
    columns,
    buckets.map((row) => [
      daily ? row.timestamp.slice(0, 10) : localTimeText(row.timestamp),
      ...groups.map((id) => round(groupPower(row, id) / 1000, 2)),
      typeof row.values.load === "number" ? round(row.values.load / 1000, 2) : null,
    ]),
    { title: labels.title },
  );
}

/** Day-ahead prices, hourly averages, in €/MWh and ct/kWh. */
export function priceTable(points: PricePoint[], labels: TableLabels): MindooTable {
  const hourly = bucketRows(
    points.map((point) => ({ timestamp: point.timestamp, values: { price: point.price } })),
    "hour",
  );
  return createMindooTable(
    [
      { key: "time", label: labels.time, type: "text" },
      { key: "eur_mwh", label: "€/MWh", type: "number" },
      { key: "ct_kwh", label: "ct/kWh", type: "number" },
    ],
    hourly.map((row) => {
      const price = row.values.price as number;
      return [localTimeText(row.timestamp), round(price, 2), round(centsPerKwh(price), 2)];
    }),
    { title: labels.title },
  );
}

/** Energy per source in the period: GWh and share of generation, largest first. */
export function energyTable(summary: MixSummary, labels: TableLabels): MindooTable {
  const groups = summary.groups.filter((group) => group.energyGWh > 0).sort((a, b) => b.energyGWh - a.energyGWh);
  return createMindooTable(
    [
      { key: "source", label: labels.source, type: "text" },
      { key: "gwh", label: "GWh", type: "number" },
      { key: "share", label: labels.share, type: "number" },
    ],
    groups.map((group) => [labels.sources[group.id as SourceGroupId] ?? group.id, group.energyGWh, group.sharePercent]),
    { title: labels.title },
  );
}
