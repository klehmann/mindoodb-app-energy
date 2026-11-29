/**
 * PrimeVue's own texts (the date picker's month and day names, its date format and the
 * labels of its buttons) in the app's language. Names and format come from `Intl`, the
 * button labels from the app's message tables.
 */
import type { Messages } from "@/i18n";

const FIRST_DAY: Record<string, number> = { "en-US": 0 };

export function primeLocale(tag: string, texts: Messages["datepicker"]) {
  const names = (options: Intl.DateTimeFormatOptions, count: number, at: (index: number) => Date) =>
    Array.from({ length: count }, (_, index) => new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" }).format(at(index)));
  // 2023-01-01 was a Sunday: PrimeVue's day lists start on Sunday.
  const day = (index: number) => new Date(Date.UTC(2023, 0, 1 + index));
  const month = (index: number) => new Date(Date.UTC(2023, index, 15));
  const dateFormat = new Intl.DateTimeFormat(tag, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" })
    .formatToParts(new Date(Date.UTC(2023, 0, 15)))
    .map((part) => (part.type === "day" ? "dd" : part.type === "month" ? "mm" : part.type === "year" ? "yy" : part.value))
    .join("");
  return {
    dayNames: names({ weekday: "long" }, 7, day),
    dayNamesShort: names({ weekday: "short" }, 7, day),
    dayNamesMin: names({ weekday: "narrow" }, 7, day),
    monthNames: names({ month: "long" }, 12, month),
    monthNamesShort: names({ month: "short" }, 12, month),
    firstDayOfWeek: FIRST_DAY[tag] ?? 1,
    dateFormat,
    aria: {
      prevMonth: texts.prevMonth,
      nextMonth: texts.nextMonth,
      prevYear: texts.prevYear,
      nextYear: texts.nextYear,
      prevDecade: texts.prevDecade,
      nextDecade: texts.nextDecade,
      chooseMonth: texts.chooseMonth,
      chooseYear: texts.chooseYear,
      chooseDate: texts.chooseDate,
    },
  };
}
