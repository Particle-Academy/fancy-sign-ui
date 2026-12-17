import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach } from "vitest";

export { act };
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots = new Map<HTMLElement, Root>();

export function render(element: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.set(container, root);
  act(() => root.render(element));
  return {
    container,
    rerender(next: ReactNode) { act(() => root.render(next)); },
    unmount() {
      if (!roots.delete(container)) return;
      act(() => root.unmount());
      container.remove();
    },
  };
}
export function cleanup() {
  for (const [container, root] of roots) {
    act(() => root.unmount());
    container.remove();
  }
  roots.clear();
}
afterEach(cleanup);

function dispatch(target: EventTarget, event: Event) {
  let accepted = false;
  act(() => { accepted = target.dispatchEvent(event); });
  return accepted;
}
function pointer(target: EventTarget, type: string, init: PointerEventInit) {
  const Pointer = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
  const event = new Pointer(type, { bubbles: true, cancelable: true, ...init });
  if (!("pointerId" in event)) Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 0 });
  return dispatch(target, event);
}
export const fireEvent = {
  click(target: EventTarget, init: MouseEventInit = {}) {
    return dispatch(target, new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  },
  change(target: HTMLElement, init: { target: { value?: string; files?: File[] } }) {
    let accepted = false;
    act(() => {
      if ("value" in init.target) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), "value")?.set;
        if (!setter) throw new Error("The field has no native value setter");
        setter.call(target, init.target.value);
      }
      if ("files" in init.target) {
        // File inputs are read-only in jsdom; retain the actual supplied File objects.
        Object.defineProperty(target, "files", { configurable: true, value: init.target.files });
      }
      accepted = target.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return accepted;
  },
  pointerDown(target: EventTarget, init: PointerEventInit = {}) { return pointer(target, "pointerdown", init); },
  pointerMove(target: EventTarget, init: PointerEventInit = {}) { return pointer(target, "pointermove", init); },
  pointerUp(target: EventTarget, init: PointerEventInit = {}) { return pointer(target, "pointerup", init); },
};

export async function waitFor<T>(assertion: () => T | Promise<T>, options: { timeout?: number; interval?: number } = {}): Promise<T> {
  // These tests fake Date for dwell reports. Use the real monotonic clock for waits.
  const end = performance.now() + (options.timeout ?? 1000);
  const interval = options.interval ?? 50;
  for (;;) {
    try { return await assertion(); }
    catch (error) { if (performance.now() >= end) throw error; }
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, Math.min(interval, Math.max(0, end - performance.now())))); });
  }
}
