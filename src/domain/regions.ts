/**
 * Countries and bidding zones the app offers, with the time zone their days are
 * counted in. Energy-Charts reads a plain date (`2026-11-28`) in the country's own time
 * zone, and the proxy needs the same zone to know which day is "today" there.
 *
 * Shared by the app and the Worker: plain data, no imports.
 *
 * @module domain/regions
 */

export interface Region {
  /** Energy-Charts `country` code. */
  country: string;
  /** Day-ahead bidding zone for `/price`, or null where Energy-Charts has none. */
  biddingZone: string | null;
  /** IANA zone the API counts the region's days in. */
  timeZone: string;
  /** ISO 3166 code for `Intl.DisplayNames`, or null for the two aggregates. */
  iso: string | null;
}

const CET = "Europe/Berlin";

export const REGIONS: readonly Region[] = [
  { country: "de", biddingZone: "DE-LU", timeZone: CET, iso: "DE" },
  { country: "at", biddingZone: "AT", timeZone: "Europe/Vienna", iso: "AT" },
  { country: "ch", biddingZone: "CH", timeZone: "Europe/Zurich", iso: "CH" },
  { country: "fr", biddingZone: "FR", timeZone: "Europe/Paris", iso: "FR" },
  { country: "nl", biddingZone: "NL", timeZone: "Europe/Amsterdam", iso: "NL" },
  { country: "be", biddingZone: "BE", timeZone: "Europe/Brussels", iso: "BE" },
  { country: "lu", biddingZone: "DE-LU", timeZone: "Europe/Luxembourg", iso: "LU" },
  { country: "dk", biddingZone: "DK1", timeZone: "Europe/Copenhagen", iso: "DK" },
  { country: "pl", biddingZone: "PL", timeZone: "Europe/Warsaw", iso: "PL" },
  { country: "cz", biddingZone: "CZ", timeZone: "Europe/Prague", iso: "CZ" },
  { country: "it", biddingZone: "IT-North", timeZone: "Europe/Rome", iso: "IT" },
  { country: "es", biddingZone: "ES", timeZone: "Europe/Madrid", iso: "ES" },
  { country: "pt", biddingZone: "PT", timeZone: "Europe/Lisbon", iso: "PT" },
  { country: "no", biddingZone: "NO1", timeZone: "Europe/Oslo", iso: "NO" },
  { country: "se", biddingZone: "SE3", timeZone: "Europe/Stockholm", iso: "SE" },
  { country: "fi", biddingZone: "FI", timeZone: "Europe/Helsinki", iso: "FI" },
  { country: "uk", biddingZone: null, timeZone: "Europe/London", iso: "GB" },
  { country: "ie", biddingZone: "IE(SEM)", timeZone: "Europe/Dublin", iso: "IE" },
  { country: "hu", biddingZone: "HU", timeZone: "Europe/Budapest", iso: "HU" },
  { country: "gr", biddingZone: "GR", timeZone: "Europe/Athens", iso: "GR" },
  { country: "eu", biddingZone: null, timeZone: CET, iso: null },
];

export const DEFAULT_COUNTRY = "de";

export function regionFor(country: string): Region | undefined {
  return REGIONS.find((region) => region.country === country);
}

/** Time zone for an Energy-Charts country or bidding zone; Central European time otherwise. */
export function timeZoneFor(selector: { country?: string | null; bzn?: string | null }): string {
  if (selector.country) return regionFor(selector.country)?.timeZone ?? CET;
  if (selector.bzn) return REGIONS.find((region) => region.biddingZone === selector.bzn)?.timeZone ?? CET;
  return CET;
}

/** The calendar date (YYYY-MM-DD) in `timeZone` at `nowMs`. */
export function localDate(nowMs: number, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(nowMs),
  );
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Every date from `start` to `end`, both included. */
export function daysBetween(start: string, end: string): string[] {
  const days: string[] = [];
  for (let day = start; day <= end && days.length < 400; day = addDays(day, 1)) days.push(day);
  return days;
}
