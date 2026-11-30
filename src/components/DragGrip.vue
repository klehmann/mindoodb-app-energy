<script setup lang="ts">
/** The visible handle of a table drag: grab it and drop the table into TeamGrid or another app. */
import { ref } from "vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
const element = ref<HTMLElement | null>(null);
defineExpose({ element });
</script>

<template>
  <span ref="element" class="drag-grip" :title="t('drag.hint')" role="button" tabindex="-1" :aria-label="t('drag.hint')">
    <i class="pi pi-th-large" aria-hidden="true" />{{ t("drag.label") }}
  </span>
</template>

<style scoped>
.drag-grip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.2rem 0.5rem;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius);
  color: var(--muted);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: grab;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
}
.drag-grip:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}
.drag-grip:active {
  cursor: grabbing;
}
.drag-grip .pi {
  font-size: 0.7rem;
}
</style>
