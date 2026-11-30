<script setup lang="ts">
/**
 * Day-ahead prices as a step line (each price holds for its interval), with zero marked
 * and tomorrow's prices set apart once they are published.
 */
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

import { formatDay, formatNumber, formatTime } from "@/domain/format";
import { bucketRows, centsPerKwh, type PricePoint } from "@/domain/mix";

import { priceTable } from "@/domain/tables";

import { niceTicks, timeTicks, useElementWidth } from "./chartScale";
import DragGrip from "./DragGrip.vue";
import { useTableDrag } from "./tableDrag";

const props = defineProps<{
  points: PricePoint[];
  locale: string;
  timeZone: string;
  /** Local date from which on prices count as "tomorrow" (YYYY-MM-DD), or null. */
  tomorrow: string | null;
}>();

const { t } = useI18n();
const host = ref<HTMLElement | null>(null);
const width = useElementWidth(host);
const height = 200;
const margin = { top: 12, right: 12, bottom: 26, left: 44 };
const showTable = ref(false);
const hover = ref<number | null>(null);
const grip = ref<InstanceType<typeof DragGrip> | null>(null);
const gripElement = computed(() => grip.value?.element ?? null);
const tableWrap = ref<HTMLElement | null>(null);
const drag = useTableDrag([gripElement, tableWrap], (labels) => (props.points.length ? priceTable(props.points, labels) : null));

const series = computed(() => {
  const spanDays = props.points.length
    ? (Date.parse(props.points.at(-1)!.timestamp) - Date.parse(props.points[0]!.timestamp)) / 86_400_000
    : 0;
  if (spanDays <= 2.1) return props.points;
  return bucketRows(
    props.points.map((point) => ({ timestamp: point.timestamp, values: { price: point.price } })),
    "hour",
  ).map((row) => ({ timestamp: row.timestamp, price: row.values.price as number }));
});

const bounds = computed(() => {
  const prices = series.value.map((point) => point.price);
  const low = Math.min(0, ...prices);
  const high = Math.max(10, ...prices);
  const ticks = niceTicks(low, high);
  return { min: ticks[0]!, max: ticks.at(-1)!, ticks };
});
const plotWidth = computed(() => Math.max(50, width.value - margin.left - margin.right));
const plotHeight = height - margin.top - margin.bottom;
/** One slot per point, so the last price keeps its step. */
const x = (index: number) => margin.left + (index / Math.max(1, series.value.length)) * plotWidth.value;
const y = (price: number) => margin.top + plotHeight - ((price - bounds.value.min) / (bounds.value.max - bounds.value.min)) * plotHeight;

const linePath = computed(() =>
  series.value.length
    ? "M" + series.value.map((point, index) => `${x(index)},${y(point.price)}H${x(index + 1)}`).join("L")
    : "",
);

const tomorrowStart = computed(() => {
  if (!props.tomorrow) return null;
  const index = series.value.findIndex((point) => point.timestamp.slice(0, 10) >= props.tomorrow!);
  return index > 0 ? x(index) : null;
});

const xTicks = computed(() =>
  timeTicks(
    series.value.map((point) => point.timestamp),
    Math.max(3, Math.floor(plotWidth.value / 70)),
  ).map((tick) => ({
    x: x(tick.index),
    label:
      tick.kind === "day"
        ? formatDay(series.value[tick.index]!.timestamp, props.locale, props.timeZone)
        : formatTime(series.value[tick.index]!.timestamp, props.locale, props.timeZone),
  })),
);

function timeLabel(timestamp: string) {
  return `${formatDay(timestamp, props.locale, props.timeZone, true)}, ${formatTime(timestamp, props.locale, props.timeZone)}`;
}

function onPointer(event: PointerEvent) {
  const box = (event.currentTarget as SVGElement).getBoundingClientRect();
  const position = ((event.clientX - box.left) / box.width) * width.value;
  const index = Math.floor(((position - margin.left) / plotWidth.value) * series.value.length);
  hover.value = Math.max(0, Math.min(series.value.length - 1, index));
}

const hovered = computed(() => (hover.value === null ? null : series.value[hover.value] ?? null));
const tooltipStyle = computed(() => {
  if (hover.value === null) return {};
  const left = x(hover.value + 0.5);
  return left > width.value * 0.6 ? { right: `${width.value - left + 10}px`, top: "8px" } : { left: `${left + 10}px`, top: "8px" };
});

const eur = (price: number) => formatNumber(price, props.locale, 2);
const ct = (price: number) => formatNumber(centsPerKwh(price), props.locale, 2);
const tableRows = computed(() =>
  bucketRows(
    props.points.map((point) => ({ timestamp: point.timestamp, values: { price: point.price } })),
    "hour",
  ).map((row) => ({ label: timeLabel(row.timestamp), price: row.values.price as number })),
);
</script>

<template>
  <section class="card" aria-labelledby="price-title">
    <div class="card__head">
      <div>
        <h2 id="price-title" class="card__title">{{ t("charts.priceTitle") }}</h2>
        <p class="card__hint">{{ t("charts.priceHint") }}</p>
      </div>
      <div v-if="points.length" class="card__actions">
        <DragGrip v-if="drag.available?.value" ref="grip" />
        <button type="button" class="link-btn" :aria-expanded="showTable" @click="showTable = !showTable">
          {{ showTable ? t("charts.hideTable") : t("charts.showTable") }}
        </button>
      </div>
    </div>

    <p v-if="!points.length" class="card__hint">{{ t("status.empty") }}</p>
    <div v-else ref="host" class="chart-host">
      <svg
        :width="width"
        :height="height"
        :viewBox="`0 0 ${width} ${height}`"
        role="img"
        :aria-label="t('charts.priceTitle')"
        @pointermove="onPointer"
        @pointerdown="onPointer"
        @pointerleave="hover = null"
      >
        <rect
          v-if="tomorrowStart !== null"
          class="tomorrow"
          :x="tomorrowStart"
          :y="margin.top"
          :width="margin.left + plotWidth - tomorrowStart"
          :height="plotHeight"
        />
        <text v-if="tomorrowStart !== null" class="tomorrow-label" :x="tomorrowStart + 6" :y="margin.top + 13">
          {{ t("charts.tomorrow") }}
        </text>
        <g class="grid">
          <line
            v-for="tick in bounds.ticks"
            :key="tick"
            :class="{ zero: tick === 0 }"
            :x1="margin.left"
            :x2="margin.left + plotWidth"
            :y1="y(tick)"
            :y2="y(tick)"
          />
        </g>
        <g class="axis-y">
          <text v-for="tick in bounds.ticks" :key="tick" :x="margin.left - 6" :y="y(tick) + 4" text-anchor="end">
            {{ formatNumber(tick, locale, 0) }}
          </text>
        </g>
        <g class="axis-x">
          <text v-for="tick in xTicks" :key="tick.x" :x="tick.x" :y="height - 6" text-anchor="middle">{{ tick.label }}</text>
        </g>
        <path :d="linePath" class="line" />
        <circle v-if="hovered && hover !== null" class="dot" :cx="x(hover + 0.5)" :cy="y(hovered.price)" r="4" />
      </svg>
      <div v-if="hovered" class="chart-tooltip" :style="tooltipStyle" role="status">
        <div class="chart-tooltip__time">{{ timeLabel(hovered.timestamp) }}</div>
        <div>{{ eur(hovered.price) }} €/MWh</div>
        <div>{{ ct(hovered.price) }} ct/kWh</div>
      </div>
    </div>

    <div v-if="showTable" ref="tableWrap" class="data-table-wrap" :class="{ 'data-table-wrap--drag': drag.available?.value }">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">{{ t("charts.time") }}</th>
            <th scope="col">€/MWh</th>
            <th scope="col">ct/kWh</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in tableRows" :key="row.label">
            <th scope="row">{{ row.label }}</th>
            <td>{{ eur(row.price) }}</td>
            <td>{{ ct(row.price) }}</td>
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
}
.grid line.zero {
  stroke: var(--chart-axis);
}
.axis-x text,
.axis-y text,
.tomorrow-label {
  fill: var(--chart-axis);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.tomorrow {
  fill: var(--bg-soft);
}
.line {
  fill: none;
  stroke: var(--chart-price);
  stroke-width: 2;
  stroke-linejoin: round;
}
.dot {
  fill: var(--chart-price);
  stroke: var(--bg);
  stroke-width: 2;
}
</style>
