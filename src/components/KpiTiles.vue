<script setup lang="ts">
/** The headline numbers of the view: renewable share, solar, wind, consumption, price, trade. */
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { formatEnergy, formatNumber, formatPercent } from "@/domain/format";
import { centsPerKwh, type MixSummary, type PriceSummary } from "@/domain/mix";

const props = defineProps<{ summary: MixSummary; prices: PriceSummary | null; locale: string }>();
const { t } = useI18n();

const group = (id: string) => props.summary.groups.find((entry) => entry.id === id);

const tiles = computed(() => {
  const solar = group("solar");
  const wind = group("wind");
  const list: { id: string; label: string; value: string; detail: string; swatch?: string }[] = [
    {
      id: "renewables",
      label: t("kpi.renewables"),
      value: props.summary.renewableSharePercent === null ? "–" : formatPercent(props.summary.renewableSharePercent, props.locale),
      detail: `${formatEnergy(props.summary.renewableGWh, props.locale)} · ${t("kpi.ofGeneration")}`,
      swatch: "var(--src-biomass)",
    },
    {
      id: "solar",
      label: t("kpi.solar"),
      value: formatEnergy(solar?.energyGWh ?? 0, props.locale),
      detail: t("kpi.share", { value: formatPercent(solar?.sharePercent ?? 0, props.locale) }),
      swatch: "var(--src-solar)",
    },
    {
      id: "wind",
      label: t("kpi.wind"),
      value: formatEnergy(wind?.energyGWh ?? 0, props.locale),
      detail: t("kpi.share", { value: formatPercent(wind?.sharePercent ?? 0, props.locale) }),
      swatch: "var(--src-wind)",
    },
  ];
  if (props.summary.loadGWh !== null) {
    list.push({
      id: "load",
      label: t("kpi.load"),
      value: formatEnergy(props.summary.loadGWh, props.locale),
      detail:
        props.summary.netImportGWh === null
          ? ""
          : `${props.summary.netImportGWh < 0 ? t("kpi.netExport") : t("kpi.netImport")} ${formatEnergy(Math.abs(props.summary.netImportGWh), props.locale)}`,
    });
  }
  if (props.prices?.average !== null && props.prices?.average !== undefined) {
    list.push({
      id: "price",
      label: t("kpi.price"),
      value: `${formatNumber(centsPerKwh(props.prices.average), props.locale, 1)} ct/kWh`,
      detail: `${t("kpi.average")} · ${formatNumber(props.prices.average, props.locale, 0)} €/MWh`,
    });
  }
  return list;
});
</script>

<template>
  <ul class="kpis">
    <li v-for="tile in tiles" :key="tile.id" class="kpi" :data-kpi="tile.id">
      <span class="kpi__label">
        <span v-if="tile.swatch" class="legend__swatch" :style="{ background: tile.swatch }" />{{ tile.label }}
      </span>
      <span class="kpi__value">{{ tile.value }}</span>
      <span class="kpi__detail">{{ tile.detail }}</span>
    </li>
  </ul>
</template>

<style scoped>
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.kpi {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.8rem 0.95rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg);
  min-width: 0;
}
.kpi__label {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--muted);
  font-size: 0.78rem;
  font-weight: 600;
}
.kpi__value {
  font-size: 1.55rem;
  font-weight: 800;
  line-height: 1.15;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.kpi__detail {
  color: var(--muted);
  font-size: 0.75rem;
}
@media (max-width: 560px) {
  .kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }
  .kpi {
    padding: 0.65rem 0.75rem;
  }
  .kpi__value {
    font-size: 1.25rem;
  }
}
</style>
