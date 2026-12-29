<script lang="ts">
  import Symbol from "./Symbol.svelte";
  let {
    label,
    options,
    value = $bindable(),
  }: { label: string; options: [number, string][]; value: number } = $props();
</script>

<div class="segments" role="group" aria-label={label}>
  {#each options as [id, title]}
    <button aria-pressed={id === value} onclick={() => (value = id)}>
      <md-ripple></md-ripple>{#if value === id}<Symbol
          name="check"
          size={18}
        />{/if}{title}
    </button>
  {/each}
</div>
