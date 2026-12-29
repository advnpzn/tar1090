<script lang="ts">
  import Symbol from "./ui/Symbol.svelte";
  import { json, type Aircraft } from "./data";
  let { a, photos }: { a: Aircraft; photos: boolean } = $props();
  let code = $derived(a.hex),
    photo = $state<Photo>();
  type Photo = {
    thumbnail: { src: string };
    link: string;
    photographer: string;
  };
  $effect(() => {
    const c = new AbortController();
    photo = undefined;
    if (photos && !code.startsWith("~"))
      json<{ photos: Photo[] }>(
        "/api/v1/aircraft/" + encodeURIComponent(code) + "/photo",
        c.signal,
      )
        .then((data) => {
          const p = data.photos[0];
          if (
            p?.thumbnail.src.startsWith("https://") &&
            p.link.startsWith("https://")
          )
            photo = p;
        })
        .catch(() => {});
    return () => c.abort();
  });
</script>

{#if photo}
  <a class="photo" href={photo.link} target="_blank" rel="noreferrer">
    <img
      src={photo.thumbnail.src}
      alt={a.reg || a.hex}
      onerror={() => (photo = undefined)}
    /><small>Photo by {photo.photographer} / Planespotters</small>
  </a>
{:else}<div class="fallback">
    <Symbol name="flight" size={77} /><span>{a.type || "Aircraft"}</span>
  </div>{/if}
