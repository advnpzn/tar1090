<script lang="ts">
  import { onMount } from "svelte";
  import { color, located, type Aircraft } from "./data";
  import { watchPhoto, type Photo } from "./photos";
  import Symbol from "./ui/Symbol.svelte";

  let {
    a,
    photos,
    open,
    title,
    subtitle,
    primary,
    secondary,
    kind,
  }: {
    a: Aircraft;
    photos: boolean;
    open: () => void;
    title: string;
    subtitle: string;
    primary: string;
    secondary: string;
    kind: "live" | "flight" | "directory" | "saved";
  } = $props();
  let tile = $state<HTMLDivElement>();
  let visible = $state(false);
  let photo = $state<Photo>();
  const code = $derived(a.hex);
  onMount(() => {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer.observe(tile!);
    return () => observer.disconnect();
  });
  $effect(() => {
    photo = undefined;
    if (photos && visible) return watchPhoto(code, (p) => (photo = p));
  });
</script>

<div class="row" bind:this={tile}>
  <span
    class="tile-image"
    style:color={kind === "live" ? color(a.alt) : undefined}
  >
    {#if photo}
      <img
        src={photo.thumbnail.src}
        alt=""
        decoding="async"
        referrerpolicy="no-referrer"
        onerror={() => (photo = undefined)}
      />
    {:else if kind === "live" && !located(a)}
      <Symbol name="location_off" />
    {:else}
      <Symbol
        name={kind === "flight"
          ? "flight_takeoff"
          : kind === "saved"
            ? "star"
            : "flight"}
        style={kind === "live"
          ? "transform:rotate(" + (a.track || 0) + "deg)"
          : ""}
      />
    {/if}
  </span>
  <button class="tile-open" onclick={open}>
    <md-ripple></md-ripple>
    <span><strong>{title}</strong><small>{subtitle}</small></span>
    {#if primary}<span class="ml-auto text-right">
        <b>{primary}</b><small>{secondary}</small>
      </span>{/if}
    <Symbol name="chevron_right" size={20} />
  </button>
  {#if photo}
    <a
      class="tile-credit"
      href={photo.link}
      target="_blank"
      rel="noreferrer"
      title="View photo on Planespotters"
    >
      &copy; {photo.photographer}
    </a>
  {/if}
</div>
