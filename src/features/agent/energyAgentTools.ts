/**
 * Mindoo Energy's tools for AI agents (WebMCP through Haven).
 *
 * With them an agent answers "How much solar power was there yesterday?" or "When is
 * electricity cheapest tomorrow?" in one call: the tools fetch the Energy-Charts data
 * through the app's proxy and hand back totals, shares and the few points that matter,
 * not thousands of 15-minute values. A timeline is there on request, by hour or day.
 *
 * - `createEnergyAgentTools(deps)` returns plain tool objects. It knows nothing about
 *   Vue or the bridge; tests pass fakes and call `execute` directly.
 * - Names carry no prefix. Haven adds `agentToolPrefix` from haven-app.json
 *   (`energy`), so agents see `energy_mix_get`.
 * - Nothing here writes data: the app has no database. `view_show` only changes what
 *   the app shows.
 */
import { MindooDBAppAgentToolError, type MindooDBAppAgentTool } from "mindoodb-app-sdk";

import {
  bucketRows,
  centsPerKwh,
  GENERATION_SERIES,
  groupPower,
  pricePoints,
  SOURCE_GROUPS,
  summarizeMix,
  summarizePrices,
  type SeriesRow,
  type SourceGroupId,
  type SourceTotal,
} from "@/domain/mix";
import { PeriodError, resolvePeriod, type DateRange } from "@/domain/period";
import { addDays, daysBetween, localDate, REGIONS, regionFor, type Region } from "@/domain/regions";
import en from "@/i18n/en";
import type { ProxyAnswer } from "@/services/energyApi";

/** What the app shows, as agents see it. */
export interface EnergyView {
  country: string;
  range: DateRange;
}

export interface EnergyAgentDeps {
  view: () => EnergyView;
  /** A short summary of what is on screen, or null while nothing is loaded. */
  onScreen: () => Record<string, unknown> | null;
  show: (view: EnergyView) => Promise<void>;
  fetchPower: (country: string, range: DateRange) => Promise<ProxyAnswer>;
  fetchPrices: (biddingZone: string, range: DateRange) => Promise<ProxyAnswer>;
  now?: () => number;
}

const SOURCE_IDS = SOURCE_GROUPS.map((group) => group.id);
/** Hour by hour for at most this many days; beyond that, use days. */
const MAX_HOURLY_DAYS = 7;
const CHEAPEST_DEFAULT = 3;
const CHEAPEST_MAX = 12;
const ATTRIBUTION = {
  power: "Energy-Charts.info (Fraunhofer ISE), CC BY 4.0",
  price: "Bundesnetzagentur | SMARD.de via Energy-Charts.info, CC BY 4.0",
};

const sourceLabel = (id: string) => (en.sources as Record<string, string>)[id] ?? id;

/** English names of the API's own series (Energy-Charts' names). */
function seriesName(answer: ProxyAnswer, id: string) {
  return answer.series.find((series) => series.id === id)?.name ?? id;
}

function regionName(region: Region) {
  if (!region.iso) return en.regions.eu;
  return new Intl.DisplayNames(["en"], { type: "region" }).of(region.iso) ?? region.country;
}

// ── Input helpers ─────────────────────────────────────────────────────

function invalid(message: string, requiredAction?: string): never {
  throw new MindooDBAppAgentToolError("INVALID_INPUT", message, requiredAction);
}

function optionalString(input: Record<string, unknown>, field: string): string | undefined {
  const value = input[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") invalid(`${field} must be a string.`);
  return value.trim() || undefined;
}

function optionalInteger(input: Record<string, unknown>, field: string, min: number, max: number) {
  const value = input[field];
  // 0 is what some agents send for "not set".
  if (value === undefined || value === null || value === 0) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    invalid(`${field} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function pickRegion(input: Record<string, unknown>, fallback: string): Region {
  const code = optionalString(input, "country")?.toLowerCase();
  const region = regionFor(code === "gb" ? "uk" : (code ?? fallback));
  if (!region) {
    invalid(
      `Unknown country "${code}".`,
      `use one of ${REGIONS.map((candidate) => candidate.country).join(", ")} (lower-case codes as Energy-Charts uses them)`,
    );
  }
  return region;
}

function pickResolution(input: Record<string, unknown>): "none" | "hour" | "day" {
  const value = optionalString(input, "resolution") ?? "none";
  if (value !== "none" && value !== "hour" && value !== "day") invalid('resolution must be "none", "hour" or "day".');
  return value;
}

function pickSources(input: Record<string, unknown>): SourceGroupId[] | null {
  const value = input.sources;
  // [] is what some agents send for "not set".
  if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) return null;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    invalid(`sources must be a list of ${SOURCE_IDS.join(", ")}.`);
  }
  const unknown = (value as string[]).filter((entry) => !(SOURCE_IDS as readonly string[]).includes(entry));
  if (unknown.length) invalid(`Unknown sources: ${unknown.join(", ")}.`, `use ${SOURCE_IDS.join(", ")}`);
  return value as SourceGroupId[];
}

function period(input: Record<string, unknown>, region: Region, fallback: DateRange, lastDayOffset: number, now: number) {
  const today = localDate(now, region.timeZone);
  const start = optionalString(input, "start");
  const end = optionalString(input, "end");
  try {
    if (!start && !end) return { range: fallback, today };
    return { range: resolvePeriod(start ?? end, end, today, addDays(today, lastDayOffset)), today };
  } catch (error) {
    if (error instanceof PeriodError) invalid(error.message);
    throw error;
  }
}

function serviceFailed(error: unknown): never {
  const status = (error as { status?: number }).status;
  throw new MindooDBAppAgentToolError(
    "FAILED",
    `Energy-Charts did not answer${status ? ` (HTTP ${status})` : ""}: ${error instanceof Error ? error.message : String(error)}`,
    "try again in a minute",
  );
}

function freshness(answer: ProxyAnswer) {
  return {
    dataAsOf: answer.fetchedAt,
    ...(answer.stale ? { stale: true, note: "Energy-Charts was busy; this is the last stored state." } : {}),
    ...(answer.missingDays.length ? { missingDays: answer.missingDays } : {}),
  };
}

function describeTotal(total: SourceTotal, label: string) {
  return {
    id: total.id,
    label,
    energyGWh: total.energyGWh,
    sharePercent: total.sharePercent,
    ...(total.peak ? { peakMW: total.peak.mw, peakAt: total.peak.timestamp } : {}),
  };
}

const round1 = (value: number) => Math.round(value * 10) / 10;

// ── Tools ─────────────────────────────────────────────────────────────

export function createEnergyAgentTools(deps: EnergyAgentDeps): MindooDBAppAgentTool[] {
  const now = () => deps.now?.() ?? Date.now();

  const getContext: MindooDBAppAgentTool = {
    name: "get_context",
    description:
      "What Mindoo Energy shows right now: the country and period on screen, the key numbers of that view " +
      "(renewable share, solar, wind, average price) once loaded, today's date in the country, and the countries " +
      'the app knows. Call it to resolve "here", "this period" or "what I am looking at".',
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async execute() {
      const view = deps.view();
      const region = regionFor(view.country) ?? REGIONS[0]!;
      return {
        view: { country: region.country, countryName: regionName(region), start: view.range.start, end: view.range.end },
        todayInCountry: localDate(now(), region.timeZone),
        timeZone: region.timeZone,
        onScreen: deps.onScreen(),
        countries: REGIONS.map((candidate) => ({
          country: candidate.country,
          name: regionName(candidate),
          biddingZone: candidate.biddingZone,
        })),
        sources: SOURCE_GROUPS.map((group) => ({ id: group.id, label: sourceLabel(group.id), series: group.series })),
      };
    },
  };

  const mixGet: MindooDBAppAgentTool = {
    name: "mix_get",
    description:
      "Electricity generation by source for a country and period (public net generation from Energy-Charts / Fraunhofer ISE). " +
      "Returns energy in GWh and share in % per source (coal, hydro, gas, nuclear, other, biomass, wind, solar), the " +
      "renewable share, consumption (load) and net import/export, plus each source's peak in MW. " +
      'For "How much solar power was there yesterday?" pass start "yesterday" and sources ["solar"]. ' +
      'Periods: "today", "yesterday", "last_7_days", "last_30_days", "this_month", "last_month", a date YYYY-MM-DD or a ' +
      "month YYYY-MM as start, optionally an end; dates are days in the country's time zone; at most 31 days, data from " +
      "2015 on. Without start it uses the period on screen. resolution \"hour\" (up to 7 days) or \"day\" adds a timeline " +
      "of average GW per source; leave it out for totals only. detail true also lists Energy-Charts' own series " +
      "(lignite vs. hard coal, wind onshore vs. offshore, ...).",
    inputSchema: {
      type: "object",
      properties: {
        country: { type: "string", description: 'Energy-Charts country code, e.g. "de", "fr", "dk". Default: the country on screen.' },
        start: { type: "string", description: 'Period or first day, e.g. "yesterday", "last_7_days", "2026-10", "2026-11-01".' },
        end: { type: "string", description: "Last day (YYYY-MM-DD), when start is a day." },
        sources: {
          type: "array",
          items: { type: "string", enum: SOURCE_IDS },
          description: "Only these sources in sources and the timeline. Totals and shares still count all sources.",
        },
        resolution: { type: "string", enum: ["none", "hour", "day"], description: 'Timeline steps. Default "none".' },
        detail: { type: "boolean", description: "Also list each Energy-Charts series." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async execute(input) {
      const view = deps.view();
      const region = pickRegion(input, view.country);
      const sources = pickSources(input);
      const resolution = pickResolution(input);
      const { range, today } = period(input, region, view.range, 0, now());
      const days = daysBetween(range.start, range.end).length;
      if (resolution === "hour" && days > MAX_HOURLY_DAYS) {
        invalid(`Hourly steps cover at most ${MAX_HOURLY_DAYS} days; this period has ${days}.`, 'use resolution "day"');
      }
      let answer: ProxyAnswer;
      try {
        answer = await deps.fetchPower(region.country, range);
      } catch (error) {
        serviceFailed(error);
      }
      const rows = answer.data as SeriesRow[];
      if (!rows.length) {
        return { country: region.country, period: range, hint: "No data for this period yet.", ...freshness(answer) };
      }
      const summary = summarizeMix(rows, answer.intervalMinutes);
      const wanted = (id: string) => !sources || (sources as string[]).includes(id);
      const timeline =
        resolution === "none"
          ? undefined
          : bucketRows(rows, resolution).map((row) => ({
              start: row.timestamp.slice(0, resolution === "hour" ? 16 : 10),
              gw: Object.fromEntries(
                SOURCE_IDS.filter(wanted).map((id) => [id, round1(groupPower(row, id) / 1000)]),
              ),
              ...(typeof row.values.load === "number" ? { loadGW: round1(row.values.load / 1000) } : {}),
            }));
      return {
        country: region.country,
        countryName: regionName(region),
        period: { ...range, days, timeZone: answer.timeZone, ...(range.end >= today ? { note: "Today is still running." } : {}) },
        generationGWh: summary.generationGWh,
        renewableGWh: summary.renewableGWh,
        renewableSharePercent: summary.renewableSharePercent,
        renewableShareOfLoadPercent: summary.renewableShareOfLoadPercent,
        loadGWh: summary.loadGWh,
        ...(summary.netImportGWh === null
          ? {}
          : { netImportGWh: summary.netImportGWh, trade: summary.netImportGWh < 0 ? "net export" : "net import" }),
        sources: summary.groups
          .filter((group) => wanted(group.id))
          .map((group) => describeTotal(group, sourceLabel(group.id))),
        ...(input.detail === true
          ? {
              series: summary.series
                .filter((entry) => GENERATION_SERIES.includes(entry.id))
                .filter((entry) => wanted(SOURCE_GROUPS.find((group) => (group.series as readonly string[]).includes(entry.id))!.id))
                .map((entry) => describeTotal(entry, seriesName(answer, entry.id))),
            }
          : {}),
        ...(timeline ? { timeline, timelineUnit: "average GW per step; start is local time" } : {}),
        ...freshness(answer),
        source: ATTRIBUTION.power,
      };
    },
  };

  const priceGet: MindooDBAppAgentTool = {
    name: "price_get",
    description:
      "Day-ahead spot market prices for a country's bidding zone and period, in EUR/MWh (divide by 10 for ct/kWh). " +
      "Returns average, minimum and maximum with their time, the cheapest and most expensive hours, and the number of " +
      'hours with negative prices. For "When is electricity cheapest tomorrow?" pass start "tomorrow"; tomorrow\'s ' +
      "prices are published around 1 pm. Periods as in energy_mix_get (also \"tomorrow\"); prices from 2019 on, hourly " +
      'before October 2025 and every 15 minutes since. resolution "hour" (up to 7 days) adds hourly averages. ' +
      "Prices are wholesale: they exclude grid fees, taxes and supplier margins.",
    inputSchema: {
      type: "object",
      properties: {
        country: { type: "string", description: 'Energy-Charts country code, e.g. "de". Default: the country on screen.' },
        start: { type: "string", description: 'Period or first day, e.g. "tomorrow", "today", "last_7_days", "2026-11-28".' },
        end: { type: "string", description: "Last day (YYYY-MM-DD), when start is a day." },
        cheapestHours: {
          type: "integer",
          minimum: 1,
          maximum: CHEAPEST_MAX,
          description: `How many cheapest and most expensive hours to list (default ${CHEAPEST_DEFAULT}).`,
        },
        resolution: { type: "string", enum: ["none", "hour"], description: 'Default "none".' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async execute(input) {
      const view = deps.view();
      const region = pickRegion(input, view.country);
      if (!region.biddingZone) {
        invalid(`Energy-Charts has no day-ahead prices for ${regionName(region)}.`, "ask for another country");
      }
      const resolution = pickResolution(input);
      if (resolution === "day") invalid('resolution must be "none" or "hour" for prices.');
      const top = optionalInteger(input, "cheapestHours", 1, CHEAPEST_MAX) ?? CHEAPEST_DEFAULT;
      const { range } = period(input, region, view.range, 1, now());
      const days = daysBetween(range.start, range.end).length;
      if (resolution === "hour" && days > MAX_HOURLY_DAYS) {
        invalid(`Hourly steps cover at most ${MAX_HOURLY_DAYS} days; this period has ${days}.`, "leave resolution out");
      }
      let answer: ProxyAnswer;
      try {
        answer = await deps.fetchPrices(region.biddingZone, range);
      } catch (error) {
        serviceFailed(error);
      }
      const points = pricePoints(answer.data as SeriesRow[]);
      if (!points.length) {
        return {
          country: region.country,
          biddingZone: region.biddingZone,
          period: range,
          hint: "No prices for this period yet. Tomorrow's prices appear around 1 pm (Central European Time).",
          ...freshness(answer),
        };
      }
      const summary = summarizePrices(points, top);
      const hour = (point: { timestamp: string; price: number }) => ({
        start: point.timestamp.slice(0, 16),
        eurPerMWh: point.price,
        ctPerKWh: Math.round(centsPerKwh(point.price) * 100) / 100,
      });
      return {
        country: region.country,
        countryName: regionName(region),
        biddingZone: region.biddingZone,
        period: { ...range, days, timeZone: answer.timeZone },
        unit: "EUR/MWh",
        intervalMinutes: answer.intervalMinutes,
        averageEurPerMWh: summary.average,
        averageCtPerKWh: summary.average === null ? null : Math.round(centsPerKwh(summary.average) * 100) / 100,
        min: summary.min ? hour(summary.min) : null,
        max: summary.max ? hour(summary.max) : null,
        negativeHours: summary.negativeHours,
        cheapestHours: summary.cheapestHours.map(hour),
        mostExpensiveHours: summary.mostExpensiveHours.map(hour),
        ...(resolution === "hour"
          ? {
              hourly: bucketRows(
                points.map((point) => ({ timestamp: point.timestamp, values: { price: point.price } })),
                "hour",
              ).map((row) => hour({ timestamp: row.timestamp, price: Math.round((row.values.price as number) * 100) / 100 })),
            }
          : {}),
        ...freshness(answer),
        source: ATTRIBUTION.price,
      };
    },
  };

  const viewShow: MindooDBAppAgentTool = {
    name: "view_show",
    description:
      "Show a country and period in the app: the charts, key numbers and prices switch to it. Use it when the user wants " +
      'to see the data, e.g. "show me last week in France". Periods as in energy_mix_get, at most 31 days. ' +
      "It changes only what is on screen for this session; the start view is set in Haven's launch parameters.",
    inputSchema: {
      type: "object",
      properties: {
        country: { type: "string", description: 'Energy-Charts country code, e.g. "fr". Default: the country on screen.' },
        start: { type: "string", description: 'Period or first day, e.g. "last_7_days", "2026-11-01".' },
        end: { type: "string", description: "Last day (YYYY-MM-DD), when start is a day." },
      },
      additionalProperties: false,
    },
    async execute(input) {
      const view = deps.view();
      const region = pickRegion(input, view.country);
      const { range } = period(input, region, view.range, 0, now());
      await deps.show({ country: region.country, range });
      return { shown: { country: region.country, countryName: regionName(region), ...range } };
    },
  };

  return [getContext, mixGet, priceGet, viewShow];
}
