<script lang="ts">
  import Symbol from "./ui/Symbol.svelte";
  import type { Aircraft } from "./data";
  import { watchPhoto, type Photo } from "./photos";
  let { a, photos }: { a: Aircraft; photos: boolean } = $props();
  let code = $derived(a.hex),
    photo = $state<Photo>();
  $effect(() => {
    photo = undefined;
    if (photos) return watchPhoto(code, (p) => (photo = p), true);
  });
</script>

{#if photo}
  <a class="photo" href={photo.link} target="_blank" rel="noreferrer">
    <img
      src={photo.thumbnail.src}
      alt={a.reg || a.hex}
      onerror={() => (photo = undefined)}
      referrerpolicy="no-referrer"
    /><small>&copy; {photo.photographer} / Planespotters</small>
  </a>
{:else}<div class="fallback">
    <Symbol name="flight" size={77} /><span>{a.type || "Aircraft"}</span>
  </div>{/if}
