<script lang="ts">
  import { feedback, nativeSwitch } from "./haptics.svelte";
  const uid = $props.id();
  let {
    label,
    checked = $bindable(),
    box = false,
  }: { label: string; checked: boolean; box?: boolean } = $props();
  function update(e: Event) {
    const control = e.currentTarget as
      HTMLElementTagNameMap["md-checkbox"] | HTMLElementTagNameMap["md-switch"];
    checked = "checked" in control ? control.checked : control.selected;
  }
</script>

<label for={uid} class={["toggle", { box }]}>
  {#if box}<md-checkbox id={uid} aria-label={label} {checked} onchange={update}
    ></md-checkbox>
  {:else if nativeSwitch && feedback.enabled}
    <input
      type="checkbox"
      {...{ switch: true }}
      id={uid}
      aria-label={label}
      bind:checked
    />
  {:else}<md-switch
      id={uid}
      aria-label={label}
      selected={checked}
      onchange={update}
    ></md-switch>{/if}
  {label}
</label>
