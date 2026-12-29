<script lang="ts">
  let {
    label,
    value = $bindable(),
    min,
    max,
    step = 1,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
  } = $props();
  function update(e: Event) {
    const n = (e.currentTarget as HTMLElementTagNameMap["md-slider"]).value;
    if (n != null && n >= min && n <= max) value = n;
  }
</script>

<md-slider
  aria-label={label}
  {min}
  max={Math.max(min + step, max)}
  {step}
  disabled={max <= min}
  {value}
  oninput={update}
></md-slider>
