<script setup lang="ts">
/** Energy per source in the period as horizontal bars, largest first, each labelled. */
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

import { formatEnergy, formatPercent } from "@/domain/format";
import type { MixSummary } from "@/domain/mix";
import { energyTable } from "@/domain/tables";

import DragGrip from "./DragGrip.vue";
import { useTableDrag } from "./tableDrag";

const props = defineProps<{ summary: MixSummary; locale: string }>();
const { t } = useI18n();
const grip = ref<InstanceType<typeof DragGrip> | null>(null);
const gripElement = computed(() => grip.value?.element ?? null);
const list = ref<HTMLElement | null>(null);
const drag = useTableDrag([gripElement, list], (labels) => energyTable(props.summary, labels));

const bars = computed(() => {
  const groups = props.summary.groups.filter((group) => group.energyGWh > 0).sort((a, b) => b.energyGWh - a.energyGWh);
  const max = Math.max(...groups.map((group) => group.energyGWh), 1);
  return groups.map((group) => ({ ...group, width: (group.energyGWh / max) * 100 }));
});
</script>

<template>
  <section class="card" aria-labelledby="energy-title">
    <div class="card__head">
      <div>
        <h2 id="energy-title" class="card__title">{{ t("charts.energyTitle") }}</h2>
        <p class="card__hint">{{ t("charts.energyHint") }}</p>
      </div>
      <DragGrip v-if="drag.available?.value" ref="grip" />
    </div>
    <ul ref="list" class="bars" :class="{ 'bars--drag': drag.available?.value }">
      <li v-for="bar in bars" :key="bar.id" class="bar">
        <span class="bar__label">{{ t(`sources.${bar.id}`) }}</span>
        <span class="bar__track">
          <span class="bar__fill" :style="{ width: `${bar.width}%`, background: `var(--src-${bar.id})` }" />
        </span>
        <span class="bar__value">{{ formatEnergy(bar.energyGWh, locale) }}</span>
        <span class="bar__share">{{ formatPercent(bar.sharePercent, locale) }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.bars {
  display: grid;
  gap: 0.45rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bars--drag {
  cursor: grab;
}
.bar {
  display: grid;
  grid-template-columns: 6.5rem 1fr auto 3rem;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
.bar__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar__track {
  height: 0.75rem;
  background: var(--bg-soft);
  border-radius: 2px;
  overflow: hidden;
}
.bar__fill {
  display: block;
  height: 100%;
  border-radius: 0 4px 4px 0;
}
.bar__value {
  text-align: right;
  font-weight: 600;
}
.bar__share {
  text-align: right;
  color: var(--muted);
}
</style>
