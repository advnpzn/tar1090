<script lang="ts">
  import Toggle from "./ui/Toggle.svelte";

  import type { Aircraft } from "./data";
  let { rows, select }: { rows: Aircraft[]; select: (a: Aircraft) => void } =
    $props();
  const keys = [
    "hex",
    "flight",
    "reg",
    "type",
    "alt",
    "gs",
    "rate",
    "track",
    "source",
    "squawk",
    "rssi",
    "seen",
    "messages",
  ] as const;
  type Key = (typeof keys)[number];
  let columns = $state<Key[]>(
      JSON.parse(localStorage.getItem("sky.columns") || "null") ||
        keys.slice(0, 9),
    ),
    key = $state<Key>("hex"),
    asc = $state(true),
    page = $state(0);
  $effect(() => localStorage.setItem("sky.columns", JSON.stringify(columns)));
  let sorted = $derived(
    [...rows].sort(
      (a, b) =>
        String(a[key] ?? "").localeCompare(String(b[key] ?? ""), "en", {
          numeric: true,
        }) * (asc ? 1 : -1),
    ),
  );
</script>

<details>
  <summary>Columns</summary>
  <div class="flex flex-wrap gap-3">
    {#each keys as k}<Toggle
        box
        label={k}
        bind:checked={
          () => columns.includes(k),
          (v) =>
            (columns = v ? [...columns, k] : columns.filter((c) => c !== k))
        }
      />{/each}
  </div>
</details>
<div class="tableScroll">
  <table>
    <thead>
      <tr>
        {#each columns as k}<th>
            <button
              onclick={() => {
                asc = key === k ? !asc : true;
                key = k;
              }}
            >
              <md-ripple></md-ripple>
              {k}
            </button>
          </th>{/each}
      </tr>
    </thead>
    <tbody>
      {#each sorted.slice(page * 50, page * 50 + 50) as row}<tr>
          {#each columns as k}<td>
              <button onclick={() => select(row)}>{row[k] ?? "-"}</button>
            </td>{/each}
        </tr>{/each}
    </tbody>
  </table>
</div>
<button disabled={!page} onclick={() => page--}>
  <md-ripple></md-ripple>Previous
</button><button
  disabled={(page + 1) * 50 >= rows.length}
  onclick={() => page++}
>
  <md-ripple></md-ripple>
  Next
</button>
