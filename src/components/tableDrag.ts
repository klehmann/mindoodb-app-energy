/**
 * Dragging the app's tables into other apps (Haven's host drag, `mindoo.table@1`).
 *
 * `App.vue` provides a {@link TableDrag} once the Haven session is there; a component
 * calls {@link useTableDrag} with the elements to bind and a function that builds its
 * table. The table is built when a drag starts, not before. Hosts without drag support
 * (or a run outside Haven) leave `available` false and nothing is bound.
 */
import { inject, onBeforeUnmount, watch, type ComputedRef, type InjectionKey, type Ref } from "vue";

import { mindooTableOffers, type MindooTable } from "@/domain/mindooTable";
import type { TableLabels } from "@/domain/tables";

export interface TableDrag {
  available: ComputedRef<boolean>;
  labels: ComputedRef<TableLabels>;
  bind: (element: HTMLElement, offers: () => ReturnType<typeof mindooTableOffers>) => () => void;
}

export const TABLE_DRAG: InjectionKey<TableDrag> = Symbol("tableDrag");

export function useTableDrag(targets: Ref<HTMLElement | null>[], table: (labels: TableLabels) => MindooTable | null) {
  const drag = inject(TABLE_DRAG, null);
  const unbinds = new Map<HTMLElement, () => void>();

  function sync() {
    const wanted = new Set(drag?.available.value ? targets.map((target) => target.value).filter((element): element is HTMLElement => !!element) : []);
    for (const [element, unbind] of unbinds) {
      if (!wanted.has(element)) {
        unbind();
        unbinds.delete(element);
      }
    }
    for (const element of wanted) {
      if (unbinds.has(element) || !drag) continue;
      unbinds.set(
        element,
        drag.bind(element, () => {
          const built = table(drag.labels.value);
          return built ? mindooTableOffers(built) : [];
        }),
      );
    }
  }

  watch([() => drag?.available.value, ...targets], sync, { flush: "post", immediate: true });
  onBeforeUnmount(() => {
    for (const unbind of unbinds.values()) unbind();
    unbinds.clear();
  });

  return { available: drag?.available };
}
