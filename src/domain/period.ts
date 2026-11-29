/**
 * Periods the app and its agent tools understand, resolved to dates in the region's
 * time zone (Energy-Charts counts days there).
 *
 * @module domain/period
 */
import { addDays, daysBetween, localDate } from "./regions";

export const PERIOD_PRESETS = ["today", "yesterday", "last_7_days", "last_30_days", "this_month", "last_month"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export interface DateRange {
  start: string;
  end: string;
}

/** Energy-Charts has generation data for Germany from here on. */
export const EARLIEST_DATE = "2015-01-01";
export const MAX_DAYS = 31;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^(\d{4})-(\d{2})$/;

function monthRange(year: number, month: number): DateRange {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return { start, end: addDays(next, -1) };
}

export function presetRange(preset: PeriodPreset, today: string): DateRange {
  switch (preset) {
    case "today":
      return { start: today, end: today };
    case "yesterday":
      return { start: addDays(today, -1), end: addDays(today, -1) };
    case "last_7_days":
      return { start: addDays(today, -6), end: today };
    case "last_30_days":
      return { start: addDays(today, -29), end: today };
    case "this_month":
      return { start: `${today.slice(0, 8)}01`, end: today };
    case "last_month": {
      const [year, month] = today.split("-").map(Number) as [number, number];
      return month === 1 ? monthRange(year - 1, 12) : monthRange(year, month - 1);
    }
  }
}

export class PeriodError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeriodError";
  }
}

/**
 * One end of a period as words or a date: "today", "yesterday", "tomorrow",
 * YYYY-MM-DD. A month YYYY-MM means its whole range.
 */
function parsePoint(text: string, today: string): DateRange {
  const value = text.trim().toLowerCase();
  if (value === "today") return { start: today, end: today };
  if (value === "yesterday") return { start: addDays(today, -1), end: addDays(today, -1) };
  if (value === "tomorrow") return { start: addDays(today, 1), end: addDays(today, 1) };
  if ((PERIOD_PRESETS as readonly string[]).includes(value)) return presetRange(value as PeriodPreset, today);
  if (DATE.test(value) && !Number.isNaN(Date.parse(value))) return { start: value, end: value };
  const month = MONTH.exec(value);
  if (month) return monthRange(Number(month[1]), Number(month[2]));
  throw new PeriodError(
    `"${text}" is not a period. Use today, yesterday, tomorrow, ${PERIOD_PRESETS.slice(2).join(", ")}, a date YYYY-MM-DD or a month YYYY-MM.`,
  );
}

/**
 * `start` (and optionally `end`) as an agent or launch parameter gives it, checked
 * against what Energy-Charts can have: not before {@link EARLIEST_DATE}, not after
 * `lastDay`, at most {@link MAX_DAYS} days.
 */
export function resolvePeriod(start: string | undefined, end: string | undefined, today: string, lastDay: string): DateRange {
  const from = parsePoint(start ?? "today", today);
  const to = end ? parsePoint(end, today) : from;
  const range = { start: from.start, end: to.end };
  if (range.end < range.start) throw new PeriodError(`The period ends (${range.end}) before it starts (${range.start}).`);
  if (range.start < EARLIEST_DATE) throw new PeriodError(`Data starts on ${EARLIEST_DATE}.`);
  if (range.start > lastDay) throw new PeriodError(`There is no data after ${lastDay} yet (today is ${today}).`);
  if (range.end > lastDay) range.end = lastDay;
  if (daysBetween(range.start, range.end).length > MAX_DAYS) {
    throw new PeriodError(`At most ${MAX_DAYS} days per request; ask for a month or less, or several requests.`);
  }
  return range;
}

export function todayIn(timeZone: string, nowMs = Date.now()) {
  return localDate(nowMs, timeZone);
}
