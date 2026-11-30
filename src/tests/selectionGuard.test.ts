import { afterEach, describe, expect, it } from "vitest";

import { guardSelectionWhileDragging, isSelectionGuardActive } from "@/components/selectionGuard";

function pointer(type: string, init: PointerEventInit = {}) {
  // jsdom has no PointerEvent constructor everywhere; a MouseEvent with the fields is enough.
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, "pointerType", { value: init.pointerType ?? "mouse" });
  return event;
}

describe("selection guard while dragging a table", () => {
  const element = document.createElement("div");
  document.body.append(element);
  const unbind = guardSelectionWhileDragging(element);

  afterEach(() => window.dispatchEvent(pointer("pointerup")));

  it("turns selection off from the press until the release", () => {
    element.textContent = "Wind 641 GWh";
    window.getSelection()!.selectAllChildren(element);
    element.dispatchEvent(pointer("pointerdown"));
    expect(isSelectionGuardActive()).toBe(true);
    expect(document.documentElement.classList.contains("table-dragging")).toBe(true);
    expect(window.getSelection()!.rangeCount).toBe(0);

    const selectStart = new Event("selectstart", { bubbles: true, cancelable: true });
    element.dispatchEvent(selectStart);
    expect(selectStart.defaultPrevented).toBe(true);

    window.dispatchEvent(pointer("pointerup"));
    expect(isSelectionGuardActive()).toBe(false);
    expect(document.documentElement.classList.contains("table-dragging")).toBe(false);
    const later = new Event("selectstart", { bubbles: true, cancelable: true });
    element.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it("ignores the right mouse button and stops listening when unbound", () => {
    element.dispatchEvent(pointer("pointerdown", { button: 2 }));
    expect(isSelectionGuardActive()).toBe(false);
    unbind();
    element.dispatchEvent(pointer("pointerdown"));
    expect(isSelectionGuardActive()).toBe(false);
  });
});
