/** Small helpers shared by the SVG charts. */
import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

/** "Nice" tick values covering `min` to `max` (steps of 1, 2, 2.5 or 5 times a power of ten). */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= raw) ?? raw;
  const ticks: number[] = [];
  const first = Math.floor(min / step + 1e-9) * step;
  const last = Math.ceil(max / step - 1e-9) * step;
  for (let value = first; value <= last + step * 1e-9; value += step) {
    ticks.push(Math.round(value * 1e6) / 1e6 + 0);
  }
  return ticks;
}

/** Width of an element, following resizes. */
export function useElementWidth(target: Ref<HTMLElement | null>, fallback = 640) {
  const width = ref(fallback);
  let observer: ResizeObserver | null = null;
  onMounted(() => {
    if (!target.value) return;
    width.value = target.value.clientWidth || fallback;
    observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next) width.value = next;
    });
    observer.observe(target.value);
  });
  onBeforeUnmount(() => observer?.disconnect());
  return width;
}

/**
 * Time ticks for an axis from `startMs` to `endMs`: every few hours within two days,
 * otherwise whole days (thinned to fit). Ticks sit on the region's local midnight or
 * hour, read from the timestamps themselves.
 */
export function timeTicks(timestamps: string[], maxTicks: number): { index: number; kind: "hour" | "day" }[] {
  if (!timestamps.length) return [];
  const spanHours = (Date.parse(timestamps.at(-1)!) - Date.parse(timestamps[0]!)) / 3_600_000;
  if (spanHours <= 50) {
    const every = spanHours <= 26 ? (maxTicks >= 8 ? 3 : 6) : 6;
    return timestamps
      .map((timestamp, index) => ({ timestamp, index }))
      .filter(({ timestamp }) => timestamp.slice(14, 16) === "00" && Number(timestamp.slice(11, 13)) % every === 0)
      .map(({ index, timestamp }) => ({ index, kind: timestamp.slice(11, 13) === "00" ? "day" : "hour" }) as const);
  }
  const days = timestamps
    .map((timestamp, index) => ({ timestamp, index }))
    .filter(({ timestamp, index }) => index === 0 || timestamps[index - 1]!.slice(0, 10) !== timestamp.slice(0, 10));
  const step = Math.max(1, Math.ceil(days.length / maxTicks));
  return days.filter((_, position) => position % step === 0).map(({ index }) => ({ index, kind: "day" as const }));
}
