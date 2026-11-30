/**
 * No text selection while a table is dragged into another app.
 *
 * Haven's host drag starts only after the pointer has moved a few pixels (or after a
 * long press on touch). In those first pixels the browser starts a text selection
 * from the pressed element, and WebKit (Safari, Haven Desktop) then marks the whole
 * card, chart included, while the ghost is already on its way. From the pointer going
 * down on a drag source until it is released, this guard turns selection off for the
 * whole page and cancels any selection that has started.
 */

const DRAGGING_CLASS = "table-dragging";
/** Released even if the pointer-up never arrives here (the host owns the gesture). */
const SAFETY_MS = 60_000;

let active = false;
let safetyTimer: ReturnType<typeof setTimeout> | null = null;

function clearSelection() {
  const selection = typeof window !== "undefined" ? window.getSelection() : null;
  if (selection && selection.rangeCount > 0) selection.removeAllRanges();
}

function preventSelection(event: Event) {
  event.preventDefault();
}

function stop() {
  if (!active) return;
  active = false;
  document.documentElement.classList.remove(DRAGGING_CLASS);
  document.removeEventListener("selectstart", preventSelection, true);
  window.removeEventListener("pointerup", stop, true);
  window.removeEventListener("pointercancel", stop, true);
  window.removeEventListener("blur", stop);
  if (safetyTimer) clearTimeout(safetyTimer);
  safetyTimer = null;
  clearSelection();
}

function start() {
  clearSelection();
  if (active) return;
  active = true;
  document.documentElement.classList.add(DRAGGING_CLASS);
  document.addEventListener("selectstart", preventSelection, true);
  window.addEventListener("pointerup", stop, true);
  window.addEventListener("pointercancel", stop, true);
  window.addEventListener("blur", stop);
  safetyTimer = setTimeout(stop, SAFETY_MS);
}

/** Guard `element`: a press on it turns text selection off until the pointer is released. */
export function guardSelectionWhileDragging(element: HTMLElement): () => void {
  const onPointerDown = (event: PointerEvent) => {
    if (event.button === 0 || event.pointerType !== "mouse") start();
  };
  element.addEventListener("pointerdown", onPointerDown);
  return () => element.removeEventListener("pointerdown", onPointerDown);
}

/** For tests. */
export function isSelectionGuardActive() {
  return active;
}
