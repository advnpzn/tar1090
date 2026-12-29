<script lang="ts">
  import { palettes } from "./palettes";
  import Symbol from "./Symbol.svelte";

  let { value = $bindable(), dark }: { value: string; dark: boolean } =
    $props();
</script>

<fieldset>
  <legend>Theme color</legend>
  <span class="name">{value}</span>
  <div class="choices">
    {#each palettes as item}
      <label title={item.name} style:--sample={dark ? item.dark : item.light}>
        <input
          type="radio"
          name="palette"
          aria-label={item.name}
          value={item.name}
          bind:group={value}
        />
        <span class="sample">
          {#if item.name === value}<Symbol name="check" size={22} />{/if}
        </span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  fieldset {
    position: relative;
    margin-block: 16px;
    min-width: 0;
  }
  legend {
    float: left;
  }
  .name {
    float: right;
    font-size: 14px;
    color: var(--sub);
  }
  .choices {
    clear: both;
    padding-top: 6px;
    display: grid;
    grid-template-columns: repeat(6, 1fr);
  }
  label {
    position: relative;
    justify-content: center;
    border-radius: 24px;
  }
  input[type="radio"] {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    padding: 0;
  }
  .sample {
    display: grid;
    place-items: center;
    width: min(36px, 76%);
    aspect-ratio: 1;
    border-radius: 50%;
    color: var(--md-sys-color-on-primary);
    background: var(--sample);
    transition: border-radius 180ms var(--ease);
    pointer-events: none;
  }
  input:checked + .sample {
    outline: 2px solid var(--sample);
    outline-offset: 3px;
  }
  input:hover + .sample,
  input:focus-visible + .sample {
    border-radius: 12px;
  }
  input:focus-visible + .sample {
    outline: 3px solid var(--ink);
    outline-offset: 3px;
  }
</style>
