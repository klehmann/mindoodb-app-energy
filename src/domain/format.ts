/**
 * Number and time formatting in the active locale (`Intl`), times in the region's own
 * time zone.
 *
 * @module domain/format
 */

export function formatNumber(value: number, locale: string, digits = 0) {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

/** Energy with a unit that keeps three significant digits: MWh, GWh or TWh. */
export function formatEnergy(gwh: number, locale: string) {
  const abs = Math.abs(gwh);
  if (abs >= 1000) return `${formatNumber(gwh / 1000, locale, abs >= 10_000 ? 1 : 2)} TWh`;
  if (abs >= 1) return `${formatNumber(gwh, locale, abs >= 100 ? 0 : 1)} GWh`;
  return `${formatNumber(gwh * 1000, locale, 0)} MWh`;
}

export function formatPercent(percent: number, locale: string, digits = 0) {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(
    percent / 100,
  );
}

export function formatPrice(eurPerMwh: number, locale: string) {
  return `${formatNumber(eurPerMwh, locale, 1)} €/MWh`;
}

export function formatTime(timestamp: string | number, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(timestamp));
}

export function formatDay(timestamp: string | number, locale: string, timeZone: string, withWeekday = false) {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(withWeekday ? { weekday: "short" } : {}),
    timeZone,
  }).format(new Date(timestamp));
}

export function formatDateTime(timestamp: string | number, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(timestamp));
}

/** "28 Nov" or "1–28 Nov 2026" for a range of dates (YYYY-MM-DD). */
export function formatRange(start: string, end: string, locale: string) {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const a = new Date(`${start}T12:00:00Z`);
  if (start === end) return format.format(a);
  return format.formatRange(a, new Date(`${end}T12:00:00Z`));
}
