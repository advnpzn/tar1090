const touch = navigator.maxTouchPoints > 0;
const vibration = touch && typeof navigator.vibrate === "function";
// WebKit provides tactile feedback on direct taps of native switches.
export const nativeSwitch =
  touch && !vibration && "switch" in document.createElement("input");
export const hasHaptics = vibration || nativeSwitch;
export const feedback = $state({
  enabled: localStorage.getItem("sky.haptics") !== "no",
});

export function pulse(event: MouseEvent) {
  if (!vibration || !feedback.enabled || !event.isTrusted) return;
  if ("pointerType" in event && event.pointerType !== "touch") return;
  if (!("pointerType" in event) && !event.detail) return;
  try {
    navigator.vibrate(10);
  } catch {
    // Device settings or a permissions policy may suppress vibration.
  }
}

export function tapFeedback(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest(
    "button, summary, md-switch, md-checkbox, md-filter-chip, md-filled-button, md-select-option, input[type=radio]",
  );
  // The sheet handles taps and gestures on pointerup, before click.
  if (
    !control ||
    control.matches(
      ":disabled, [disabled], [aria-disabled=true], .grip, .show-sheet, .hide-sheet",
    )
  )
    return;
  pulse(event);
}
