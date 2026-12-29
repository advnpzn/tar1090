<script lang="ts">
  import { onMount } from "svelte";
  let hint = $state(""),
    x = $state(0),
    y = $state(0);
  onMount(() => {
    let timer: ReturnType<typeof setTimeout>;
    function clear() {
      clearTimeout(timer);
      // Removing a focused element can dispatch focusout during a Svelte render.
      queueMicrotask(() => (hint = ""));
    }
    function show(e: Event) {
      const button = (e.target as Element)?.closest<HTMLElement>("[data-tip]");
      if (!button || (e instanceof PointerEvent && e.pointerType !== "mouse"))
        return;
      if (e.type === "focusin" && !button.matches(":focus-visible")) return;
      clear();
      timer = setTimeout(() => {
        if (!button.isConnected) return;
        const b = button.getBoundingClientRect();
        x = Math.min(innerWidth - 95, Math.max(95, b.left + b.width / 2));
        y = b.bottom + 42 < innerHeight ? b.bottom + 6 : b.top - 36;
        hint = button.dataset.tip || "";
      }, 450);
    }
    for (const name of ["pointerover", "focusin"])
      document.addEventListener(name, show);
    const dismiss = [
      "pointerout",
      "focusout",
      "pointerdown",
      "keydown",
      "scroll",
    ];
    for (const name of dismiss) document.addEventListener(name, clear, true);
    return () => {
      clear();
      for (const name of ["pointerover", "focusin"])
        document.removeEventListener(name, show);
      for (const name of dismiss)
        document.removeEventListener(name, clear, true);
    };
  });
</script>

{#if hint}<div
    role="tooltip"
    class="tip"
    style:left={x + "px"}
    style:top={y + "px"}
  >
    {hint}
  </div>{/if}
