<script lang="ts" generics="T extends string | boolean | number">
  let {
    label,
    value = $bindable(),
    options,
  }: { label: string; value: T; options: [T, string][] } = $props();
  function change(e: Event) {
    const input =
      e.currentTarget as HTMLElementTagNameMap["md-outlined-select"];
    const selected = options.find(([id]) => String(id) === input.value);
    if (selected) value = selected[0];
  }
</script>

<md-outlined-select
  {label}
  aria-label={label}
  value={String(value)}
  menu-positioning="popover"
  onchange={change}
>
  {#each options as [id, text]}
    <md-select-option value={String(id)} selected={id === value}>
      <div slot="headline">{text}</div>
    </md-select-option>
  {/each}
</md-outlined-select>
