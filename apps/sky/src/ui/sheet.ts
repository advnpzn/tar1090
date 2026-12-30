import { pulse } from "./haptics.svelte";

export type SheetPosition = "hidden" | "peek" | "full";

// The grip and the map's reopen button share one pointer gesture. Only these
// handles capture gestures so scrolling and map panning keep their native input.
export function dragSheet(
  button: HTMLButtonElement,
  settle: (to: SheetPosition) => void,
  tap: () => void,
) {
  const workspace = button.closest<HTMLElement>(".workspace")!;
  const events = new AbortController();
  const options = { signal: events.signal };
  let pointer: number | undefined,
    start = 0,
    offset = 0,
    moved = false,
    handled = false;
  function reset() {
    pointer = undefined;
    delete workspace.dataset.dragging;
    workspace.style.removeProperty("--drag-y");
  }
  button.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      pointer = e.pointerId;
      start = e.clientY;
      moved = handled = false;
      const panel = workspace.querySelector(".panel")!;
      offset = new DOMMatrixReadOnly(getComputedStyle(panel).transform).m42;
      button.setPointerCapture(pointer);
    },
    options,
  );
  button.addEventListener(
    "pointermove",
    (e) => {
      if (pointer !== e.pointerId) return;
      const dy = e.clientY - start;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true;
      workspace.dataset.dragging = "";
      workspace.style.setProperty("--drag-y", offset + dy + "px");
    },
    options,
  );
  button.addEventListener(
    "pointerup",
    (e) => {
      if (pointer !== e.pointerId) return;
      const dy = e.clientY - start;
      // Browsers can omit the synthetic click immediately after a swipe.
      // Handle touch taps here and keep native clicks for mouse and keyboard.
      handled = moved || e.pointerType === "touch";
      if (!moved && handled) {
        pulse(e);
        tap();
      } else if (moved && Math.abs(dy) >= 24) {
        pulse(e);
        if (dy > 0) settle("hidden");
        else if (
          workspace.dataset.sheet === "hidden" &&
          -dy < workspace.clientHeight * 0.55
        )
          settle("peek");
        else settle("full");
      }
      reset();
    },
    options,
  );
  button.addEventListener("lostpointercapture", reset, options);
  button.addEventListener("pointercancel", reset, options);
  button.addEventListener(
    "click",
    (e) => {
      if (handled && e.detail > 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { ...options, capture: true },
  );
  return () => {
    events.abort();
    if (pointer !== undefined) reset();
  };
}
