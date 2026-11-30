<script setup lang="ts">
/**
 * Generation by source as a stacked area chart (average GW per interval), with the
 * consumption as a dashed line on top. Hover or touch shows every value at that time;
 * the table view lists the same numbers.
 */
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

import { formatDay, formatNumber, formatTime } from "@/domain/format";
import { bucketRows, groupPower, SOURCE_GROUPS, type SeriesRow } from "@/domain/mix";

import { mixTable } from "@/domain/tables";

import { niceTicks, useElementWidth } from "./chartScale";
import DragGrip from "./DragGrip.vue";
import { useTableDrag } from "./tableDrag";

const props = defineProps<{
  rows: SeriesRow[];
  locale: string;
  timeZone: string;
  /** The period's first and last day (YYYY-MM-DD): the time axis spans them whole. */
  start: string;
  end: string;
}>();

const { t } = useI18n();
const host = ref<HTMLElement | null>(null);
const width = useElementWidth(host);
const height = 280;
const margin = { top: 12, right: 12, bottom: 26, left: 44 };
const showTable = ref(false);
const hover = ref<number | null>(null);
const grip = ref<InstanceType<typeof DragGrip> | null>(null);
const gripElement = computed(() => grip.value?.element ?? null);
const tableWrap = ref<HTMLElement | null>(null);

/** Native steps for up to two days, hourly averages beyond. */
const points = computed(() => {
  const spanDays = props.rows.length ? (Date.parse(props.rows.at(-1)!.timestamp) - Date.parse(props.rows[0]!.timestamp)) / 86_400_000 : 0;
  return spanDays > 2.1 ? bucketRows(props.rows, "hour") : props.rows;
});

/** Groups with any generation in the period, in stack order (bottom to top). */
const groups = computed(() =>
  SOURCE_GROUPS.map((group) => group.id).filter((id) => points.value.some((row) => groupPower(row, id) > 0)),
);

const stacks = computed(() =>
  points.value.map((row) => {
    let base = 0;
    const bands = groups.value.map((id) => {
      const gw = groupPower(row, id) / 1000;
      const band = { id, from: base, to: base + gw, gw };
      base += gw;
      return band;
    });
    const load = typeof row.values.load === "number" ? row.values.load / 1000 : null;
    return { timestamp: row.timestamp, bands, total: base, load };
  }),
);

const yTicks = computed(() => niceTicks(0, Math.max(1, ...stacks.value.map((stack) => Math.max(stack.total, stack.load ?? 0)))));
const yMax = computed(() => yTicks.value.at(-1)!);
const plotWidth = computed(() => Math.max(50, width.value - margin.left - margin.right));
const plotHeight = height - margin.top - margin.bottom;
/** The axis runs from the first day's midnight to the last day's end, so a running day shows what is still to come. */
const domain = computed(() => {
  const offset = props.rows[0]?.timestamp.slice(19) || "Z";
  const from = Date.parse(`${props.start}T00:00:00${offset}`);
  const lastOffset = props.rows.at(-1)?.timestamp.slice(19) || offset;
  const nextDay = new Date(Date.parse(`${props.end}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const to = Date.parse(`${nextDay}T00:00:00${lastOffset}`);
  return { from, span: Math.max(1, to - from) };
});
const times = computed(() => stacks.value.map((stack) => Date.parse(stack.timestamp)));
const xAt = (ms: number) => margin.left + ((ms - domain.value.from) / domain.value.span) * plotWidth.value;
const x = (index: number) => xAt(times.value[index] ?? domain.value.from);
const y = (gw: number) => margin.top + plotHeight - (gw / yMax.value) * plotHeight;

const areaPaths = computed(() =>
  groups.value.map((id, position) => {
    const top = stacks.value.map((stack, index) => `${x(index)},${y(stack.bands[position]!.to)}`);
    const bottom = stacks.value.map((stack, index) => `${x(index)},${y(stack.bands[position]!.from)}`).reverse();
    return { id, d: `M${top.join("L")}L${bottom.join("L")}Z` };
  }),
);

const loadPath = computed(() => {
  const parts = stacks.value
    .map((stack, index) => (stack.load === null ? null : `${x(index)},${y(stack.load)}`))
    .filter((part): part is string => part !== null);
  return parts.length > 1 ? `M${parts.join("L")}` : "";
});

/** Ticks on the domain: every 3 or 6 hours within two days, else whole days (thinned to fit). */
const xTicks = computed(() => {
  const hourMs = 3_600_000;
  const spanHours = domain.value.span / hourMs;
  const room = Math.max(3, Math.floor(plotWidth.value / 70));
  const ticks: { x: number; label: string }[] = [];
  if (spanHours <= 50) {
    const every = spanHours <= 26 && room >= 8 ? 3 : 6;
    for (let hour = 0; hour < spanHours; hour += every) {
      const ms = domain.value.from + hour * hourMs;
      ticks.push({
        x: xAt(ms),
        label: hour % 24 === 0 ? formatDay(ms, props.locale, props.timeZone) : formatTime(ms, props.locale, props.timeZone),
      });
    }
    return ticks;
  }
  const days = Math.round(spanHours / 24);
  const step = Math.max(1, Math.ceil(days / room));
  for (let day = 0; day < days; day += step) {
    const ms = domain.value.from + day * 24 * hourMs;
    ticks.push({ x: xAt(ms), label: formatDay(ms, props.locale, props.timeZone) });
  }
  return ticks;
});

const multiDay = computed(() => stacks.value.length > 0 && stacks.value[0]!.timestamp.slice(0, 10) !== stacks.value.at(-1)!.timestamp.slice(0, 10));
function timeLabel(timestamp: string) {
  const time = formatTime(timestamp, props.locale, props.timeZone);
  return multiDay.value ? `${formatDay(timestamp, props.locale, props.timeZone, true)}, ${time}` : time;
}

function onPointer(event: PointerEvent) {
  const svg = event.currentTarget as SVGElement;
  const box = svg.getBoundingClientRect();
  const position = ((event.clientX - box.left) / box.width) * width.value;
  const ms = domain.value.from + ((position - margin.left) / plotWidth.value) * domain.value.span;
  let best = 0;
  times.value.forEach((time, index) => {
    if (Math.abs(time - ms) < Math.abs(times.value[best]! - ms)) best = index;
  });
  hover.value = stacks.value.length ? best : null;
}

const hovered = computed(() => (hover.value === null ? null : stacks.value[hover.value] ?? null));
const tooltipStyle = computed(() => {
  if (hover.value === null) return {};
  const left = x(hover.value);
  const flip = left > width.value * 0.6;
  return flip ? { right: `${width.value - left + 10}px`, top: "8px" } : { left: `${left + 10}px`, top: "8px" };
});

const gw = (value: number) => formatNumber(value, props.locale, 1);

const drag = useTableDrag([gripElement, tableWrap], (labels) => (props.rows.length ? mixTable(props.rows, groups.value, labels) : null));

/** Hourly rows for the table (daily beyond a week), so it stays readable. */
const tableRows = computed(() => {
  const spanDays = props.rows.length ? (Date.parse(props.rows.at(-1)!.timestamp) - Date.parse(props.rows[0]!.timestamp)) / 86_400_000 : 0;
  return bucketRows(props.rows, spanDays > 7 ? "day" : "hour").map((row) => ({
    label: spanDays > 7 ? formatDay(row.timestamp, props.locale, props.timeZone, true) : timeLabel(row.timestamp),
    values: groups.value.map((id) => groupPower(row, id) / 1000),
    load: typeof row.values.load === "number" ? row.values.load / 1000 : null,
  }));
});
</script>

<template>
  <section class="card mix-chart" aria-labelledby="mix-title">
    <div class="card__head">
      <div>
        <h2 id="mix-title" class="card__title">{{ t("charts.mixTitle") }}</h2>
        <p class="card__hint">{{ t("charts.mixHint") }}</p>
      </div>
      <div class="card__actions">
        <DragGrip v-if="drag.available?.value && rows.length" ref="grip" />
        <button type="button" class="link-btn" :aria-expanded="showTable" @click="showTable = !showTable">
          {{ showTable ? t("charts.hideTable") : t("charts.showTable") }}
        </button>
      </div>
    </div>

    <div ref="host" class="chart-host">
      <svg
        :width="width"
        :height="height"
        :viewBox="`0 0 ${width} ${height}`"
        role="img"
        :aria-label="t('charts.mixTitle')"
        @pointermove="onPointer"
        @pointerdown="onPointer"
        @pointerleave="hover = null"
      >
        <g class="grid">
          <line v-for="tick in yTicks" :key="tick" :x1="margin.left" :x2="margin.left + plotWidth" :y1="y(tick)" :y2="y(tick)" />
        </g>
        <g class="axis-y">
          <text v-for="tick in yTicks" :key="tick" :x="margin.left - 6" :y="y(tick) + 4" text-anchor="end">
            {{ formatNumber(tick, locale, tick % 1 ? 1 : 0) }}
          </text>
        </g>
        <g class="axis-x">
          <text v-for="tick in xTicks" :key="tick.x" :x="tick.x" :y="height - 6" :text-anchor="tick.x < margin.left + 20 ? 'start' : 'middle'">{{ tick.label }}</text>
        </g>
        <path
          v-for="area in areaPaths"
          :key="area.id"
          :d="area.d"
          class="band"
          :style="{ fill: `var(--src-${area.id})`, strokeWidth: stacks.length > 300 ? 0.6 : 1.5 }"
        />
        <path v-if="loadPath" :d="loadPath" class="load" />
        <line
          v-if="hover !== null"
          class="crosshair"
          :x1="x(hover)"
          :x2="x(hover)"
          :y1="margin.top"
          :y2="margin.top + plotHeight"
        />
      </svg>
      <div v-if="hovered" class="chart-tooltip" :style="tooltipStyle" role="status">
        <div class="chart-tooltip__time">{{ timeLabel(hovered.timestamp) }}</div>
        <div v-for="band in [...hovered.bands].reverse()" :key="band.id" class="chart-tooltip__row">
          <span class="legend__swatch" :style="{ background: `var(--src-${band.id})` }" />
          <span>{{ t(`sources.${band.id}`) }}</span>
          <span>{{ gw(band.gw) }} GW</span>
        </div>
        <div class="chart-tooltip__row chart-tooltip__row--total">
          <span />
          <span>{{ t("charts.total") }}</span>
          <span>{{ gw(hovered.total) }} GW</span>
        </div>
        <div v-if="hovered.load !== null" class="chart-tooltip__row">
          <span class="legend__line" />
          <span>{{ t("charts.load") }}</span>
          <span>{{ gw(hovered.load) }} GW</span>
        </div>
      </div>
    </div>

    <ul class="legend">
      <li v-for="id in [...groups].reverse()" :key="id" class="legend__item">
        <span class="legend__swatch" :style="{ background: `var(--src-${id})` }" />{{ t(`sources.${id}`) }}
      </li>
      <li class="legend__item"><span class="legend__line" />{{ t("charts.load") }}</li>
    </ul>

    <div v-if="showTable" ref="tableWrap" class="data-table-wrap" :class="{ 'data-table-wrap--drag': drag.available?.value }">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">{{ t("charts.time") }}</th>
            <th v-for="id in groups" :key="id" scope="col">{{ t(`sources.${id}`) }}</th>
            <th scope="col">{{ t("charts.load") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in tableRows" :key="row.label">
            <th scope="row">{{ row.label }}</th>
            <td v-for="(value, index) in row.values" :key="index">{{ gw(value) }}</td>
            <td>{{ row.load === null ? "–" : gw(row.load) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.chart-host {
  position: relative;
  width: 100%;
  touch-action: pan-y;
}
svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.grid line {
  stroke: var(--chart-grid);
  stroke-width: 1;
}
.axis-x text,
.axis-y text {
  fill: var(--chart-axis);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.band {
  stroke: var(--bg);
  stroke-width: 1.5;
  stroke-linejoin: round;
}
.load {
  fill: none;
  stroke: var(--chart-load);
  stroke-width: 2;
  stroke-dasharray: 5 4;
}
.crosshair {
  stroke: var(--chart-axis);
  stroke-width: 1;
}
</style>
