<script setup lang="ts">
import DatePicker from "primevue/datepicker";
import Select from "primevue/select";
import SelectButton from "primevue/selectbutton";
import { usePrimeVue } from "primevue/config";
import { computed, onMounted, provide, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import { primeLocale } from "@/app/primeLocale";
import { useEnergyApp, type PresetChoice } from "@/app/useEnergyApp";
import EnergyBars from "@/components/EnergyBars.vue";
import KpiTiles from "@/components/KpiTiles.vue";
import MixChart from "@/components/MixChart.vue";
import PriceChart from "@/components/PriceChart.vue";
import { guardSelectionWhileDragging } from "@/components/selectionGuard";
import { TABLE_DRAG } from "@/components/tableDrag";
import { formatDateTime, formatRange } from "@/domain/format";
import { pricePoints, SOURCE_GROUPS, type SeriesRow, type SourceGroupId } from "@/domain/mix";
import type { TableLabels } from "@/domain/tables";
import { EARLIEST_DATE, MAX_DAYS } from "@/domain/period";
import { addDays, localDate, REGIONS } from "@/domain/regions";
import { messages } from "@/i18n";

const { t } = useI18n();
const app = useEnergyApp();
onMounted(() => void app.connect());

const primevue = usePrimeVue();
watch(
  () => app.locale.value,
  (locale) => {
    Object.assign(primevue.config.locale ?? {}, primeLocale(app.intlLocale.value, messages[locale].datepicker));
  },
  { immediate: true },
);

const regionNames = computed(() => new Intl.DisplayNames([app.intlLocale.value], { type: "region" }));
const countryOptions = computed(() =>
  REGIONS.map((region) => ({
    value: region.country,
    label: region.iso ? (regionNames.value.of(region.iso) ?? region.country) : t("regions.eu"),
  })),
);
const country = computed({
  get: () => app.country.value,
  set: (value: string) => app.setView({ country: value }),
});

const quickPresets: PresetChoice[] = ["today", "yesterday", "last_7_days", "last_30_days"];
const presetOptions = computed(() => quickPresets.map((value) => ({ value, label: t(`controls.presets.${value}`) })));
const preset = computed({
  get: () => (quickPresets.includes(app.preset.value) ? app.preset.value : null),
  set: (value: PresetChoice | null) => {
    if (value) app.setView({ preset: value });
  },
});

const toIso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const fromIso = (iso: string) => new Date(`${iso}T12:00:00`);
const today = computed(() => localDate(Date.now(), app.region.value.timeZone));
const pickedDates = ref<Date[] | null>(null);
watch(
  () => app.range.value,
  (range) => {
    pickedDates.value = [fromIso(range.start), fromIso(range.end)];
  },
  { immediate: true },
);
function onDates(value: Date | Date[] | (Date | null)[] | null | undefined) {
  if (!Array.isArray(value) || !value[0] || !value[1]) return;
  const start = toIso(value[0]);
  let end = toIso(value[1]);
  if (end > addDays(start, MAX_DAYS - 1)) end = addDays(start, MAX_DAYS - 1);
  app.setView({ range: { start, end } });
}

const rows = computed(() => (app.power.value?.data ?? []) as SeriesRow[]);
const points = computed(() => (app.prices.value ? pricePoints(app.prices.value.data as SeriesRow[]) : []));
const tomorrow = computed(() => (app.range.value.end === today.value ? addDays(today.value, 1) : null));
const timeZone = computed(() => app.power.value?.timeZone ?? app.region.value.timeZone);
const asOf = computed(() =>
  app.power.value?.fetchedAt ? formatDateTime(app.power.value.fetchedAt, app.intlLocale.value, timeZone.value) : null,
);
const periodLabel = computed(() => formatRange(app.range.value.start, app.range.value.end, app.intlLocale.value));

// Tables can be dragged into TeamGrid and other apps (Haven's host drag, mindoo.table@1).
const countryName = computed(() => countryOptions.value.find((option) => option.value === app.country.value)?.label ?? app.country.value);
const tableLabels = computed<TableLabels>(() => ({
  time: t("charts.time"),
  date: t("drag.day"),
  load: t("charts.load"),
  source: t("charts.source"),
  share: t("drag.share"),
  title: `${t("app.title")} · ${countryName.value} · ${periodLabel.value}`,
  sources: Object.fromEntries(SOURCE_GROUPS.map((group) => [group.id, t(`sources.${group.id}`)])) as Record<SourceGroupId, string>,
}));
provide(TABLE_DRAG, {
  available: computed(() => typeof app.session.value?.drag?.bindSource === "function"),
  labels: tableLabels,
  bind: (element, offers) => {
    const unbindDrag = app.session.value?.drag?.bindSource(element, { offers }) ?? (() => undefined);
    const unguard = guardSelectionWhileDragging(element);
    return () => {
      unbindDrag();
      unguard();
    };
  },
});
</script>

<template>
  <div class="page">
    <header class="top">
      <div class="brand">
        <h1 class="brand__title">{{ t("app.title") }}</h1>
        <p class="brand__subtitle">{{ t("app.subtitle") }} · {{ periodLabel }}</p>
      </div>
      <div class="controls">
        <label class="visually-hidden" for="country">{{ t("controls.country") }}</label>
        <Select
          v-model="country"
          input-id="country"
          :options="countryOptions"
          option-label="label"
          option-value="value"
          :aria-label="t('controls.country')"
          class="control-country"
        />
        <SelectButton
          v-model="preset"
          :options="presetOptions"
          option-label="label"
          option-value="value"
          :allow-empty="false"
          :aria-label="t('controls.period')"
          class="control-presets"
        />
        <DatePicker
          :model-value="pickedDates"
          selection-mode="range"
          :manual-input="false"
          :min-date="fromIso(EARLIEST_DATE)"
          :max-date="fromIso(today)"
          show-icon
          icon-display="input"
          :aria-label="t('controls.dates')"
          class="control-dates"
          @update:model-value="onDates"
        />
      </div>
    </header>

    <p v-if="app.error.value" class="banner banner--error" role="alert">
      {{ t("status.error", { message: app.error.value }) }}
      <button type="button" class="link-btn" @click="app.load()">{{ t("status.retry") }}</button>
    </p>
    <p v-else-if="app.power.value?.stale && asOf" class="banner banner--warn" role="status">
      {{ t("status.stale", { time: asOf }) }}
    </p>

    <main v-if="app.mix.value" class="grid">
      <KpiTiles class="span-all" :summary="app.mix.value" :prices="app.priceSummary.value" :locale="app.intlLocale.value" />
      <MixChart
        class="span-all"
        :rows="rows"
        :locale="app.intlLocale.value"
        :time-zone="timeZone"
        :start="app.range.value.start"
        :end="app.range.value.end"
      />
      <PriceChart
        v-if="app.region.value.biddingZone"
        class="span-2"
        :points="points"
        :locale="app.intlLocale.value"
        :time-zone="timeZone"
        :tomorrow="tomorrow"
      />
      <section v-else class="card span-2">
        <h2 class="card__title">{{ t("charts.priceTitle") }}</h2>
        <p class="card__hint">{{ t("charts.noPrices") }}</p>
      </section>
      <EnergyBars :summary="app.mix.value" :locale="app.intlLocale.value" />
    </main>
    <p v-else-if="app.loading.value" class="placeholder" role="status">{{ t("status.loading") }}</p>
    <p v-else-if="!app.error.value" class="placeholder">{{ t("status.empty") }}</p>

    <footer class="footer">
      <span v-if="asOf">{{ t("status.updated", { time: asOf }) }}<span v-if="app.loading.value"> · {{ t("status.loading") }}</span></span>
      <span>
        {{ t("footer.data") }}:
        <a href="https://www.energy-charts.info" target="_blank" rel="noopener">Energy-Charts.info</a> (Fraunhofer ISE) ·
        {{ t("footer.prices") }}: Bundesnetzagentur |
        <a href="https://www.smard.de" target="_blank" rel="noopener">SMARD.de</a> ·
        {{ t("footer.license") }}:
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>
      </span>
    </footer>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 82rem;
  margin: 0 auto;
  padding: 1rem 1.25rem 1.25rem;
  min-height: 100%;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.25rem;
}
.brand__title {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 800;
  color: var(--chrome-title);
  letter-spacing: -0.01em;
}
.brand__subtitle {
  margin: 0.1rem 0 0;
  color: var(--muted);
  font-size: 0.85rem;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.control-country {
  min-width: 11rem;
}
.control-dates {
  width: 15rem;
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}
.span-all {
  grid-column: 1 / -1;
}
.span-2 {
  grid-column: span 2;
}
.banner {
  margin: 0;
  padding: 0.6rem 0.8rem;
  border-radius: var(--radius);
  font-size: 0.85rem;
}
.banner--error {
  background: var(--danger-soft);
  color: var(--danger);
}
.banner--warn {
  background: var(--warn-soft);
  color: var(--warn);
}
.placeholder {
  margin: 3rem 0;
  text-align: center;
  color: var(--muted);
}
.footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.4rem 1rem;
  margin-top: auto;
  padding-top: 0.5rem;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.75rem;
}
.footer a {
  color: var(--accent);
}
@media (max-width: 900px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .span-2 {
    grid-column: auto;
  }
}
@media (max-width: 560px) {
  .page {
    padding: 0.75rem;
  }
  .controls,
  .control-country,
  .control-dates {
    width: 100%;
  }
  .control-presets {
    display: flex;
    width: 100%;
  }
  .control-presets :deep(.p-togglebutton) {
    flex: 1 1 auto;
    padding-inline: 0.2rem;
    font-size: 0.8rem;
    white-space: nowrap;
  }
}
</style>
