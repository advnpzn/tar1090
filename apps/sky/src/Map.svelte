<script lang="ts">
  import Toggle from "./ui/Toggle.svelte";
  import { pulse } from "./ui/haptics.svelte";

  import { onMount, untrack } from "svelte";
  import {
    Map as GLMap,
    LngLatBounds,
    setWorkerUrl,
    type GeoJSONSource,
    type StyleSpecification,
  } from "maplibre-gl";
  import worker from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
  import "maplibre-gl/dist/maplibre-gl.css";
  import { color, located, type Point, type Aircraft, api } from "./data";
  import Symbol from "./ui/Symbol.svelte";
  let {
    planes,
    paths,
    selection,
    select,
    follow = $bindable(),
    labels = $bindable(),
    base = $bindable(),
    dark,
    accent,
    center,
    zoom,
    compact,
    covered,
    scale,
    overview,
  }: {
    planes: Aircraft[];
    paths: Point[][];
    selection: string[];
    select: (a: Aircraft) => void;
    follow: boolean;
    labels: boolean;
    base: string;
    dark: boolean;
    accent: string;
    center: [number, number];
    zoom: number;
    compact: boolean;
    covered: number;
    scale: number;
    overview: Point[];
  } = $props();
  let host: HTMLDivElement,
    map: GLMap,
    ready = $state(false),
    loadingStyle = $state(true),
    started = $state(false),
    failed = $state(false),
    raster = $state(false),
    menu = $state(false),
    heat = $state(false),
    error = $state("");
  let fitted = false,
    previous = new Map<string, string>();
  let bearing = $state(0);
  let needle = $state<SVGGElement>();
  function resetBearing() {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    needle?.getAnimations().forEach((animation) => animation.cancel());
    if (Math.abs(bearing) < 0.1 && !reduced) {
      needle?.animate(
        {
          transform: [
            "rotate(0deg)",
            "rotate(-18deg)",
            "rotate(6deg)",
            "rotate(0deg)",
          ],
        },
        { duration: 360, easing: "ease-out" },
      );
    }
    map.resetNorth({ duration: reduced ? 0 : 480 });
  }
  let style = $derived(base === "auto" ? (dark ? "dark" : "liberty") : base);
  const source = (id: string) => map.getSource(id) as GeoJSONSource;
  function icon(fill: string, big: boolean) {
    const c = document.createElement("canvas");
    c.width = 88;
    c.height = 88;
    const ctx = c.getContext("2d")!;
    ctx.scale(2, 2);
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "white";
    ctx.fillStyle = fill;
    const shape = new Path2D(
      big
        ? "M22 2 Q25 3 25 10 L25 16 42 26 42 30 25 25 24 35 30 39 30 41 22 40 14 41 14 39 20 35 19 25 2 30 2 26 19 16 19 10 Q19 3 22 2Z"
        : "M22 3 Q25 5 24 16 L39 24 39 27 24 23 23 34 28 38 28 40 22 39 16 40 16 38 21 34 20 23 5 27 5 24 20 16 Q19 5 22 3Z",
    );
    ctx.shadowColor = "#15264699";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.stroke(shape);
    ctx.shadowBlur = 0;
    ctx.fill(shape);
    return ctx.getImageData(0, 0, 88, 88);
  }
  function setup() {
    if (map.getSource("traffic")) return;
    previous.clear();
    for (const id of ["coverage", "trails", "traffic"])
      map.addSource(id, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
    for (const a of [0, 10000, 20000, 30000, 40000, null])
      for (const big of [true, false])
        map.addImage(color(a) + big, icon(color(a), big), { pixelRatio: 2 });
    map.addLayer({
      id: "density",
      type: "heatmap",
      source: "coverage",
      paint: {
        "heatmap-radius": 24,
        "heatmap-opacity": 0.65,
        "heatmap-weight": [
          "interpolate",
          ["linear"],
          ["get", "hits"],
          0,
          0,
          30,
          1,
        ],
      },
    });
    map.addLayer({
      id: "lines",
      type: "line",
      source: "trails",
      paint: {
        "line-color": ["get", "color"],
        "line-width": 3,
        "line-opacity": 0.86,
      },
      layout: { "line-cap": "round" },
    });
    map.addLayer({
      id: "ring",
      type: "circle",
      source: "traffic",
      filter: ["==", ["get", "active"], true],
      paint: {
        "circle-color": accent,
        "circle-opacity": 0.16,
        "circle-radius": 23,
        "circle-stroke-color": accent,
        "circle-stroke-width": 1.5,
      },
    });
    map.addLayer({
      id: "planes",
      source: "traffic",
      type: "symbol",
      layout: {
        "icon-image": ["get", "icon"],
        "icon-rotate": ["get", "angle"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-size": 0.88,
      },
    });
    map.addLayer({
      id: "labels",
      type: "symbol",
      source: "traffic",
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 12,
        "text-offset": [0, 2],
        "text-padding": 5,
      },
      paint: {
        "text-color": dark ? "#fff" : "#142947",
        "text-halo-color": dark ? "#101923" : "#fff",
        "text-halo-width": 2,
      },
    });
    ready = true;
  }
  $effect(() => {
    if (!started) return;
    const theme = style,
      ctl = new AbortController();
    ready = false;
    loadingStyle = true;
    error = "";
    fetch("https://tiles.openfreemap.org/styles/" + theme, {
      signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(9000)]),
    })
      .then((r) => r.json())
      .then((s: StyleSpecification) => {
        if (!ctl.signal.aborted) {
          s.layers = s.layers.filter(
            (layer) => !layer.id.startsWith("highway-shield"),
          );
          raster = false;
          map.setStyle(s, { diff: false });
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) {
          error = "Using fallback map";
          raster = true;
          map.setStyle(
            {
              version: 8,
              glyphs:
                "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
              sources: {
                osm: {
                  type: "raster",
                  tileSize: 256,
                  tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                  attribution: "&copy; OpenStreetMap contributors",
                },
              },
              layers: [{ id: "base", type: "raster", source: "osm" }],
            },
            { diff: false },
          );
        }
      });
    return () => ctl.abort();
  });
  $effect(() => {
    if (!ready) return;
    map.setPaintProperty("ring", "circle-color", accent);
    map.setPaintProperty("ring", "circle-stroke-color", accent);
  });
  $effect(() => {
    if (!ready) return;
    map.setLayoutProperty("labels", "visibility", labels ? "visible" : "none");
    map.setLayoutProperty("planes", "icon-size", 0.88 * scale);
  });
  $effect(() => {
    if (!ready) return;
    const next = new Map<string, string>();
    const add = planes.filter(located).flatMap((p) => {
      const properties = {
        angle: p.track || 0,
        active: selection.includes(p.hex),
        name: p.flight || p.hex.toUpperCase(),
        icon: color(p.alt) + /^(B7[478]|A3[3458])/.test(p.type || ""),
      };
      const coords = [p.lon, p.lat],
        stamp = JSON.stringify([coords, properties]);
      next.set(p.hex, stamp);
      if (previous.get(p.hex) === stamp) return [];
      return [
        {
          type: "Feature" as const,
          id: p.hex,
          properties,
          geometry: { type: "Point" as const, coordinates: coords },
        },
      ];
    });
    const remove = [...previous.keys()].filter(
      (id) => !next.has(id) || next.get(id) !== previous.get(id),
    );
    if (add.length || remove.length)
      source("traffic").updateData({ add, remove });
    previous = next;
  });
  $effect(() => {
    if (!ready) return;
    const features = paths.flatMap((path) =>
      path.flatMap((p, i) => {
        const last = path[i - 1];
        if (!last || !located(p) || !located(last) || p.ts - last.ts > 60)
          return [];
        return [
          {
            type: "Feature" as const,
            properties: { color: color(p.alt) },
            geometry: {
              type: "LineString" as const,
              coordinates: [
                [last.lon, last.lat],
                [p.lon, p.lat],
              ],
            },
          },
        ];
      }),
    );
    source("trails").setData({ type: "FeatureCollection", features });
  });
  $effect(() => {
    if (!ready) return;
    const c = new AbortController();
    if (heat)
      api<{ lat: number; lon: number; hits: number }[]>(
        "statistics/coverage",
        c.signal,
      )
        .then((rows) => {
          if (!c.signal.aborted)
            source("coverage").setData({
              type: "FeatureCollection",
              features: rows.map((p) => ({
                type: "Feature",
                properties: { hits: p.hits },
                geometry: { type: "Point", coordinates: [p.lon, p.lat] },
              })),
            });
        })
        .catch(() => {
          if (!c.signal.aborted) error = "Coverage unavailable";
        });
    else
      source("coverage").setData({ type: "FeatureCollection", features: [] });
    return () => c.abort();
  });
  function padding() {
    const workspace = host.closest(".workspace")!;
    const layout = getComputedStyle(workspace);
    if (layout.display === "grid" || layout.getPropertyValue("--available")) {
      const height = Math.max(0, host.clientHeight - covered);
      const horizontal = height < 290;
      return {
        top: Math.min(60, height * 0.4),
        bottom: covered + Math.min(horizontal ? 50 : 32, height * 0.33),
        left: 30,
        right: horizontal ? 30 : 78,
      };
    }
    return {
      top: 55,
      left: compact
        ? 50
        : (parseInt(getComputedStyle(host).getPropertyValue("--wide")) || 360) +
          55,
      right: 75,
      bottom: 80,
    };
  }
  export function fit(
    points: Point[] = [...planes, ...paths.flat(), ...overview],
  ) {
    if (!map) return;
    fitted = true;
    const good = points.filter(located);
    if (!good.length) {
      map.easeTo({ center, zoom });
      return;
    }
    const b = new LngLatBounds();
    good.forEach((p) => b.extend([p.lon, p.lat]));
    map.fitBounds(b, { maxZoom: 8.5, padding: padding(), duration: 0 });
  }
  export function move(key: string) {
    if (!map) return;
    if (key === "q") map.zoomOut();
    else if (key === "e") map.zoomIn();
    else
      map.panBy([
        key === "d" ? 100 : key === "a" ? -100 : 0,
        key === "s" ? 100 : -100,
      ]);
  }
  $effect(() => {
    if (!started) return;
    const pts = planes.some(located) ? planes : overview;
    if (!fitted && pts.some(located)) untrack(() => fit(pts));
    const p = planes.find((a) => a.hex === selection.at(-1));
    if (follow && p && located(p)) {
      const pad = padding();
      map.easeTo({
        center: [p.lon, p.lat],
        duration: 450,
        offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
      });
    }
  });
  $effect(() => {
    if (!ready || !covered) return;
    // Recenter a selected flight when its card opens, preserving the zoom
    // and any manual pan when the user slides the card away.
    untrack(() => {
      const target = planes.find((a) => a.hex === selection.at(-1));
      if (!target || !located(target) || follow) return;
      const pad = padding();
      map.easeTo({
        center: [target.lon, target.lat],
        offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2],
        duration: 300,
      });
    });
  });
  onMount(() => {
    try {
      setWorkerUrl(worker);
      map = new GLMap({
        container: host,
        center,
        zoom,
        attributionControl: false,
        maxPitch: 0,
      });
      map.on("error", (e) => console.warn("Map resource", e.error?.message));
      map.on("rotate", () => (bearing = map.getBearing()));
      map.on("style.load", setup);
      map.on("idle", () => {
        if (ready) loadingStyle = false;
      });
      map.on("resize", () => {
        const p = planes.find((a) => a.hex === selection.at(-1));
        if (p && located(p)) fit([p]);
      });
      map.on("dragstart", () => {
        follow = false;
        fitted = true;
      });
      map.on("zoomstart", (e) => {
        if (e.originalEvent) fitted = true;
      });
      map.on("click", (e) => {
        if (!ready) return;
        const { x, y } = e.point;
        const f = map.queryRenderedFeatures(
          [
            [x - 13, y - 13],
            [x + 13, y + 13],
          ],
          { layers: ["planes"] },
        )[0];
        const p = planes.find((a) => a.hex === f?.id);
        if (p) {
          pulse(e.originalEvent);
          select(p);
        }
      });
      map.on("mousemove", (e) => {
        if (ready)
          map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, {
            layers: ["planes"],
          }).length
            ? "pointer"
            : "";
      });
      started = true;
      return () => map.remove();
    } catch {
      failed = true;
    }
  });
</script>

<div class="map" aria-busy={!failed && loadingStyle} bind:this={host}></div>
{#if failed}<p class="mapError">
    Map unavailable. Use the aircraft list or enable WebGL.
  </p>
{:else}
  {#if loadingStyle}
    <md-linear-progress
      class="mapProgress"
      indeterminate
      aria-label="Loading map"
    ></md-linear-progress>
  {/if}
  {#if error}<span class="mapError">{error}</span>{/if}
  <div class="map-credit">
    {#if !raster}
      <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
        &copy; OpenMapTiles
      </a>
    {/if}
    <a
      href="https://www.openstreetmap.org/copyright"
      target="_blank"
      rel="noreferrer"
    >
      &copy; OpenStreetMap
    </a>
  </div>
  <aside class="tools">
    <div class="stack">
      <button
        aria-label="Zoom in"
        data-tip="Zoom in"
        onclick={() => map.zoomIn()}
      >
        <md-ripple></md-ripple>
        <Symbol name="add" />
      </button><button
        aria-label="Zoom out"
        data-tip="Zoom out"
        onclick={() => map.zoomOut()}
      >
        <md-ripple></md-ripple>
        <Symbol name="remove" />
      </button>
    </div>
    <div class="stack">
      <button
        aria-label="Fit traffic"
        data-tip="Fit traffic"
        onclick={() => {
          follow = false;
          fit();
        }}
      >
        <md-ripple></md-ripple>
        <Symbol name="my_location" />
      </button><button
        aria-label="Reset bearing"
        data-tip="Reset bearing"
        onclick={resetBearing}
      >
        <md-ripple></md-ripple>
        <svg
          class="compass"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="9.3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          />
          <g transform={`rotate(${-bearing} 12 12)`}>
            <g bind:this={needle} style="transform-origin:12px 12px">
              <path d="M12 4.4 15.6 12H8.4Z" fill="#e14442" />
              <path d="M12 19.6 8.4 12H15.6Z" fill="currentColor" />
              <circle cx="12" cy="12" r="1.3" fill="var(--surface)" />
            </g>
          </g>
        </svg>
      </button><button
        aria-label="Map layers"
        data-tip="Map layers"
        aria-expanded={menu}
        class={["", { active: menu }]}
        onclick={() => (menu = !menu)}
      >
        <md-ripple></md-ripple>
        <Symbol name="layers" filled={menu} />
      </button>
    </div>
    {#if menu}<div class="layers surface">
        <h3>Map style</h3>
        {#each [["auto", "Match theme"], ["liberty", "Day"], ["dark", "Night"], ["positron", "Minimal"]] as option}
          <button
            aria-pressed={base === option[0]}
            onclick={() => (base = option[0])}
          >
            <md-ripple></md-ripple>
            {option[1]}{#if base === option[0]}<Symbol name="check" />{/if}
          </button>{/each}
        <Toggle label="Flight labels" bind:checked={labels} />
        <Toggle label="All-time coverage" bind:checked={heat} />
      </div>{/if}
  </aside>
{/if}
