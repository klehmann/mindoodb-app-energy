/**
 * Turning Energy-Charts' power series into what people (and agents) ask about: how much
 * energy each source produced in a period, the renewable share, peaks, imports and
 * exports, and day-ahead price statistics.
 *
 * Units: the API delivers average power per interval in MW. Energy is power times the
 * interval length: MW × (minutes / 60) = MWh. Totals are reported in GWh.
 *
 * @module domain/mix
 */

/** One interval: start time (ISO with the region's offset) and the series values. */
export interface SeriesRow {
  timestamp: string;
  values: Record<string, number | null>;
}

/** Source groups for charts. Their order is the stack order, bottom to top. */
export const SOURCE_GROUPS = [
  { id: "coal", series: ["fossil_brown_coal_lignite", "fossil_hard_coal"], renewable: false },
  { id: "hydro", series: ["hydro_run_of_river", "hydro_water_reservoir", "hydro_pumped_storage"], renewable: true },
  { id: "gas", series: ["fossil_gas", "fossil_coal_derived_gas"], renewable: false },
  { id: "nuclear", series: ["nuclear"], renewable: false },
  { id: "other", series: ["fossil_oil", "waste", "others", "geothermal"], renewable: false },
  { id: "biomass", series: ["biomass"], renewable: true },
  { id: "wind", series: ["wind_onshore", "wind_offshore"], renewable: true },
  { id: "solar", series: ["solar"], renewable: true },
] as const;

export type SourceGroupId = (typeof SOURCE_GROUPS)[number]["id"];

/** Series that are generation (counted into the mix). Load, shares and trade are not. */
export const GENERATION_SERIES: readonly string[] = SOURCE_GROUPS.flatMap((group) => [...group.series]);

/**
 * Renewable generation, as Energy-Charts counts it. Pumped storage is not renewable
 * (it returns energy taken from the grid), geothermal is.
 */
export const RENEWABLE_SERIES: readonly string[] = [
  "solar",
  "wind_onshore",
  "wind_offshore",
  "biomass",
  "hydro_run_of_river",
  "hydro_water_reservoir",
  "geothermal",
];

export function groupOf(seriesId: string): SourceGroupId | null {
  return SOURCE_GROUPS.find((group) => (group.series as readonly string[]).includes(seriesId))?.id ?? null;
}

/** Interval length in hours, from the declared minutes or the first two rows. */
export function intervalHours(rows: SeriesRow[], intervalMinutes: number | null | undefined): number {
  if (intervalMinutes && intervalMinutes > 0) return intervalMinutes / 60;
  if (rows.length >= 2) {
    const step = (Date.parse(rows[1]!.timestamp) - Date.parse(rows[0]!.timestamp)) / 3_600_000;
    if (step > 0) return step;
  }
  return 0.25;
}

function value(row: SeriesRow, id: string): number {
  const raw = row.values[id];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

/** Generation of one group in an interval, MW. Never negative. */
export function groupPower(row: SeriesRow, group: SourceGroupId): number {
  const spec = SOURCE_GROUPS.find((candidate) => candidate.id === group)!;
  let sum = 0;
  for (const id of spec.series as readonly string[]) sum += Math.max(0, value(row, id));
  return sum;
}

export interface Peak {
  mw: number;
  timestamp: string;
}

export interface SourceTotal {
  id: string;
  energyGWh: number;
  /** Share of all generation, %. */
  sharePercent: number;
  peak: Peak | null;
}

export interface MixSummary {
  /** Number of intervals with data. */
  intervals: number;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  generationGWh: number;
  renewableGWh: number;
  /** Renewable share of generation, %. */
  renewableSharePercent: number | null;
  /** Renewable generation relative to load, % (can exceed 100 in a windy, sunny hour). */
  renewableShareOfLoadPercent: number | null;
  loadGWh: number | null;
  /** Positive: net import; negative: net export. */
  netImportGWh: number | null;
  groups: SourceTotal[];
  /** Each generation series of the API, largest first. */
  series: SourceTotal[];
}

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** Sum energy, shares and peaks over `rows`. */
export function summarizeMix(rows: SeriesRow[], intervalMinutes?: number | null): MixSummary {
  const hours = intervalHours(rows, intervalMinutes);
  const seriesEnergy = new Map<string, number>();
  const seriesPeak = new Map<string, Peak>();
  const groupEnergy = new Map<string, number>();
  const groupPeak = new Map<string, Peak>();
  let load = 0;
  let loadSeen = false;
  let trade = 0;
  let tradeSeen = false;

  for (const row of rows) {
    for (const id of GENERATION_SERIES) {
      if (!(id in row.values)) continue;
      const mw = Math.max(0, value(row, id));
      seriesEnergy.set(id, (seriesEnergy.get(id) ?? 0) + mw * hours);
      if (mw > (seriesPeak.get(id)?.mw ?? -1)) seriesPeak.set(id, { mw, timestamp: row.timestamp });
    }
    for (const group of SOURCE_GROUPS) {
      const mw = groupPower(row, group.id);
      groupEnergy.set(group.id, (groupEnergy.get(group.id) ?? 0) + mw * hours);
      if (mw > (groupPeak.get(group.id)?.mw ?? -1)) groupPeak.set(group.id, { mw, timestamp: row.timestamp });
    }
    if (typeof row.values.load === "number") {
      load += row.values.load * hours;
      loadSeen = true;
    }
    if (typeof row.values.cross_border_electricity_trading === "number") {
      trade += row.values.cross_border_electricity_trading * hours;
      tradeSeen = true;
    }
  }

  const generation = [...seriesEnergy.values()].reduce((sum, mwh) => sum + mwh, 0);
  const renewable = RENEWABLE_SERIES.reduce((sum, id) => sum + (seriesEnergy.get(id) ?? 0), 0);
  const share = (mwh: number) => (generation > 0 ? round((mwh / generation) * 100, 1) : 0);
  const total = (id: string, energy: Map<string, number>, peaks: Map<string, Peak>): SourceTotal => {
    const mwh = energy.get(id) ?? 0;
    const peak = peaks.get(id);
    return {
      id,
      energyGWh: round(mwh / 1000, 2),
      sharePercent: share(mwh),
      peak: peak && peak.mw > 0 ? { mw: round(peak.mw, 0), timestamp: peak.timestamp } : null,
    };
  };

  return {
    intervals: rows.length,
    firstTimestamp: rows[0]?.timestamp ?? null,
    lastTimestamp: rows.at(-1)?.timestamp ?? null,
    generationGWh: round(generation / 1000, 2),
    renewableGWh: round(renewable / 1000, 2),
    renewableSharePercent: generation > 0 ? round((renewable / generation) * 100, 1) : null,
    renewableShareOfLoadPercent: loadSeen && load > 0 ? round((renewable / load) * 100, 1) : null,
    loadGWh: loadSeen ? round(load / 1000, 2) : null,
    netImportGWh: tradeSeen ? round(trade / 1000, 2) : null,
    groups: SOURCE_GROUPS.map((group) => total(group.id, groupEnergy, groupPeak)),
    series: [...seriesEnergy.keys()]
      .map((id) => total(id, seriesEnergy, seriesPeak))
      .filter((entry) => entry.energyGWh > 0)
      .sort((a, b) => b.energyGWh - a.energyGWh),
  };
}

/**
 * Average rows into buckets: `hour` or `day` (by the local date and hour in the
 * timestamp, so a day is the region's calendar day, DST included).
 */
export function bucketRows(rows: SeriesRow[], size: "hour" | "day"): SeriesRow[] {
  const keyLength = size === "hour" ? 13 : 10;
  const buckets = new Map<string, { first: SeriesRow; sums: Map<string, number>; counts: Map<string, number> }>();
  for (const row of rows) {
    const key = row.timestamp.slice(0, keyLength);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { first: row, sums: new Map(), counts: new Map() };
      buckets.set(key, bucket);
    }
    for (const [id, raw] of Object.entries(row.values)) {
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      bucket.sums.set(id, (bucket.sums.get(id) ?? 0) + raw);
      bucket.counts.set(id, (bucket.counts.get(id) ?? 0) + 1);
    }
  }
  return [...buckets.values()].map(({ first, sums, counts }) => ({
    timestamp: size === "hour" ? first.timestamp.slice(0, 13) + ":00:00" + first.timestamp.slice(19) : first.timestamp,
    values: Object.fromEntries([...sums].map(([id, sum]) => [id, sum / counts.get(id)!])),
  }));
}

/** Energy per day (GWh) for each group: one entry per calendar day. */
export function dailyEnergy(rows: SeriesRow[], intervalMinutes?: number | null) {
  const byDay = new Map<string, SeriesRow[]>();
  for (const row of rows) {
    const day = row.timestamp.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), row]);
  }
  return [...byDay].map(([date, dayRows]) => ({ date, summary: summarizeMix(dayRows, intervalMinutes) }));
}

// ── Prices ────────────────────────────────────────────────────────────

export interface PricePoint {
  timestamp: string;
  /** EUR/MWh. */
  price: number;
}

export interface PriceSummary {
  count: number;
  unit: "EUR/MWh";
  average: number | null;
  min: PricePoint | null;
  max: PricePoint | null;
  /** Hours with a negative hourly average. */
  negativeHours: number;
  /** The cheapest whole hours (hourly averages), cheapest first. */
  cheapestHours: PricePoint[];
  mostExpensiveHours: PricePoint[];
}

export function pricePoints(rows: SeriesRow[]): PricePoint[] {
  return rows
    .map((row) => ({ timestamp: row.timestamp, price: row.values.day_ahead_price }))
    .filter((point): point is PricePoint => typeof point.price === "number" && Number.isFinite(point.price));
}

export function summarizePrices(points: PricePoint[], topHours = 3): PriceSummary {
  if (!points.length) {
    return { count: 0, unit: "EUR/MWh", average: null, min: null, max: null, negativeHours: 0, cheapestHours: [], mostExpensiveHours: [] };
  }
  let min = points[0]!;
  let max = points[0]!;
  let sum = 0;
  for (const point of points) {
    sum += point.price;
    if (point.price < min.price) min = point;
    if (point.price > max.price) max = point;
  }
  const hourly = bucketRows(
    points.map((point) => ({ timestamp: point.timestamp, values: { day_ahead_price: point.price } })),
    "hour",
  ).map((row) => ({ timestamp: row.timestamp, price: round(row.values.day_ahead_price as number, 2) }));
  const byPrice = [...hourly].sort((a, b) => a.price - b.price);
  return {
    count: points.length,
    unit: "EUR/MWh",
    average: round(sum / points.length, 2),
    min: { timestamp: min.timestamp, price: round(min.price, 2) },
    max: { timestamp: max.timestamp, price: round(max.price, 2) },
    negativeHours: hourly.filter((point) => point.price < 0).length,
    cheapestHours: byPrice.slice(0, topHours),
    mostExpensiveHours: byPrice.slice(-topHours).reverse(),
  };
}

/** EUR/MWh → ct/kWh (what households read on their bill). */
export function centsPerKwh(eurPerMwh: number): number {
  return eurPerMwh / 10;
}
