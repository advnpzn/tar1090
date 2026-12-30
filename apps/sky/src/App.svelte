<script lang="ts">
  import Choice from "./ui/Choice.svelte";
  import Palette from "./ui/Palette.svelte";
  import { paletteFor } from "./ui/palettes";
  import Toggle from "./ui/Toggle.svelte";
  import Slider from "./ui/Slider.svelte";
  import Tip from "./ui/Tip.svelte";

  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { dragSheet, type SheetPosition } from "./ui/sheet";
  import {
    feedback,
    hasHaptics,
    nativeSwitch,
    tapFeedback,
  } from "./ui/haptics.svelte";
  import { get, set } from "idb-keyval";
  import { Dialog } from "bits-ui";
  import Symbol from "./ui/Symbol.svelte";
  import {
    type Flight,
    type Frame,
    type Aircraft,
    type Page,
    type Point,
    api,
    now,
    json,
    normalize,
    lookup,
    alt,
    clock,
    speed,
    fmt,
    located,
    matches,
    fullTrack,
    local,
    replayAt,
  } from "./data";
  import Playback from "./playback.worker?worker";
  import type SkyMap from "./Map.svelte";
  import AircraftImage from "./AircraftImage.svelte";
  import AircraftTile from "./AircraftTile.svelte";
  import { country } from "./country";
  import Detail from "./Detail.svelte";
  const mapModule = import("./Map.svelte");
  const tabs = [
    { name: "Live", icon: "radar" },
    { name: "History", icon: "history" },
    { name: "Aircraft", icon: "flight" },
    { name: "Statistics", icon: "bar_chart" },
  ] as const;
  const params = new URLSearchParams(location.search);
  const initial = params.get("icao")?.toLowerCase().split(",") || [];
  const pref = (k: string, d: string) => localStorage.getItem("sky." + k) ?? d;
  let config = $state({
    name: "Sky",
    photos: true,
    routes: true,
    center: [78.8, 12.1] as [number, number],
    zoom: 6.6,
  });
  let tab = $state(0),
    theme = $state(pref("theme", "system")),
    paletteName = $state<string>(paletteFor(pref("palette", "Violet")).name),
    palette = $derived(paletteFor(paletteName)),
    systemDark = $state(matchMedia("(prefers-color-scheme: dark)").matches),
    dark = $derived(theme === "system" ? systemDark : theme === "dark");
  const accent = $derived(dark ? palette.dark : palette.light);
  let metric = $state(pref("units", "ft") === "m"),
    labels = $state(
      params.has("enableLabels") || pref("labels", "yes") === "yes",
    ),
    base = $state(pref("base", "auto")),
    scale = $state(+pref("scale", "1")),
    external = $state(pref("external", "yes") === "yes");
  const phone = new MediaQuery(
    "(width < 560px), (width < 760px) and (height > 520px)",
  );
  const initiallyCompact = params.has("hideSideBar") || params.has("kiosk");
  let compact = $state(initiallyCompact),
    sideHidden = $derived(compact && !phone.current),
    sheet = $state<SheetPosition>(
      initial.length && !initiallyCompact ? "peek" : "hidden",
    ),
    expanded = $derived(sheet === "full"),
    filters = $state(false),
    settings = $state(false),
    savedOnly = $state(false),
    table = $state(false);
  let saved = $state<string[]>([]),
    selection = $state(initial),
    multi = $state(initial.length > 1),
    follow = $state(false),
    isolate = $state(initial.length > 0 && !params.has("noIsolation")),
    allTracks = $state(params.has("allTracks"));
  let search = $state<HTMLInputElement>(),
    query = $state(
      params.get("reg") ||
        params.get("filterCallSign") ||
        params.get("filterType") ||
        "",
    ),
    minimum = $state<number | undefined>(
      params.has("filterAltMin")
        ? Number(params.get("filterAltMin"))
        : undefined,
    ),
    maximum = $state<number | undefined>(
      params.has("filterAltMax")
        ? Number(params.get("filterAltMax"))
        : undefined,
    );
  let military = $state(params.has("mil")),
    source = $state(""),
    squawk = $state(""),
    toast = $state(""),
    notice: ReturnType<typeof setTimeout>;
  let shown = $state(60);
  let fallback = $state.raw<Record<string, Awaited<ReturnType<typeof lookup>>>>(
    {},
  );
  const queued = new Set<string>();
  async function fillMissing(planes: Aircraft[]) {
    const codes = planes
      .map((a) => a.hex)
      .filter(
        (code) => !metadata[code] && !(code in fallback) && !queued.has(code),
      )
      .slice(0, 30);
    if (!codes.length) return;
    const next: typeof fallback = {};
    codes.forEach((code) => queued.add(code));
    for (const code of codes) {
      try {
        next[code] = await lookup(code);
      } catch {
        break;
      }
    }
    codes.forEach((code) => queued.delete(code));
    fallback = Object.fromEntries(
      Object.entries({ ...fallback, ...next }).slice(-3000),
    );
  }
  let live = $state.raw<Aircraft[]>([]),
    lastUpdate = $state(0),
    wall = $state(now()),
    connected = $state(false),
    archive = $state("starting"),
    recent = $state.raw<Flight[]>([]),
    overview = $state.raw<Point[]>([]);
  let status = $derived(
    !lastUpdate && !connected
      ? "Connecting"
      : !connected
        ? "Disconnected"
        : wall - lastUpdate > 12
          ? "Delayed"
          : "Connected",
  );
  let list = $state.raw<Flight[]>([]),
    profile = $state<Flight>(),
    more = $state(false),
    loading = $state(false),
    failure = $state(false);
  let start = $state(""),
    end = $state(""),
    session = $state<Flight>(),
    historyPoints = $state.raw<Point[]>([]),
    buffer = $state.raw<Aircraft[]>([]),
    cursor = $state(0),
    playing = $state(false),
    rate = $state(5),
    loadingTrack = $state(false),
    playError = $state(false);
  let minTime = $derived(
      session?.first || (start ? Date.parse(start) / 1000 : 0),
    ),
    maxTime = $derived(session?.last || (end ? Date.parse(end) / 1000 : wall));
  let map = $state<ReturnType<typeof SkyMap>>(),
    trails = $state.raw<Record<string, Point[]>>({}),
    metadata = $state.raw<Record<string, Flight>>({});
  let current = $derived.by(() => {
    if (tab === 1) {
      if (session) {
        const p = historyPoints.findLast((p) => p.ts <= cursor);
        return p && cursor - p.ts <= 60 ? [{ ...session, ...p }] : [];
      }
      return cursor ? replayAt(buffer, cursor) : [];
    }
    if (tab !== 0) return [];
    return live.map((a) => {
      const m = metadata[a.hex] || fallback[a.hex];
      return {
        ...a,
        operator: metadata[a.hex]?.operator,
        reg: m?.reg,
        type: m?.type,
        model: m?.model,
        military: m?.military,
      };
    });
  });
  let visible = $derived(
    tab !== 0
      ? current.filter((a) => !isolate || selection.includes(a.hex))
      : current.filter(
          (a) =>
            matches(a, query) &&
            (!savedOnly || saved.includes(a.hex)) &&
            (!military || a.military) &&
            (!source || a.source?.split("_")[0] === source) &&
            (!squawk || a.squawk === squawk) &&
            (minimum == null || Number(a.alt) >= minimum) &&
            (maximum == null || Number(a.alt) <= maximum) &&
            (!isolate || selection.includes(a.hex)),
        ),
  );
  let selected = $derived(current.find((a) => a.hex === selection.at(-1)));
  let paths = $derived.by(() => {
    if (tab === 1) {
      if (session) return [historyPoints.filter((p) => p.ts <= cursor)];
      const groups: Record<string, Point[]> = {};
      for (const p of buffer)
        if (p.ts <= cursor) (groups[p.hex] ??= []).push(p);
      return Object.values(groups);
    }
    return visible
      .filter((a) => allTracks || selection.includes(a.hex))
      .map((a) => trails[a.hex] || []);
  });
  function notify(msg: string) {
    toast = msg;
    clearTimeout(notice);
    notice = setTimeout(() => (toast = ""), 3500);
  }
  function toggleSaved(code: string) {
    saved = saved.includes(code)
      ? saved.filter((c) => c !== code)
      : [...saved, code];
    set("favorites", saved.slice()).catch(() =>
      notify("Unable to save favourites"),
    );
  }
  function clearSelection() {
    selection = [];
    follow = false;
    isolate = false;
  }
  function resetFilters() {
    minimum = maximum = undefined;
    source = squawk = query = "";
    military = savedOnly = isolate = false;
  }
  function filterValue(e: Event) {
    return (e.currentTarget as HTMLElementTagNameMap["md-outlined-text-field"])
      .value;
  }
  function altitudeValue(e: Event) {
    const value = filterValue(e);
    return value && Number.isFinite(+value) ? +value : undefined;
  }
  let sessionRequest: AbortController | undefined;
  function navigate(t: number, push = true) {
    sessionRequest?.abort();
    session = undefined;
    requested = -1;
    cursor = 0;
    playing = false;
    buffer = [];
    historyPoints = [];
    profile = undefined;
    playError = false;
    loadingTrack = false;
    clearSelection();
    filters = false;
    sheet = t === 0 ? "hidden" : "full";
    compact = false;
    table = false;
    tab = t;
    resetFilters();
    if (push)
      history.pushState(null, "", "?view=" + tabs[t].name.toLowerCase());
  }
  async function openProfile(code: string, push = true) {
    if (!/^~?[a-f0-9]{6}$/i.test(code)) return;
    navigate(2, push);
    history.replaceState(null, "", "?aircraft=" + code);
    try {
      const p = await api<Flight>("aircraft/" + encodeURIComponent(code));
      if (tab === 2) profile = p;
    } catch {
      notify("No sightings for this aircraft yet");
    }
  }
  function select(a: Aircraft) {
    if (tab === 2) {
      openProfile(a.hex);
      return;
    }
    if (multi && selection.includes(a.hex)) {
      selection = selection.filter((c) => c !== a.hex);
      return;
    }
    selection = multi ? [...selection, a.hex] : [a.hex];
    compact = table = filters = false;
    sheet = "peek";
    if (located(a)) map?.fit([a]);
    if (tab === 0)
      history.pushState(
        null,
        "",
        "?icao=" + selection.join(",") + "&noIsolation",
      );
  }
  function close() {
    if (tab === 1 && session) {
      navigate(1);
      return;
    }
    if (tab === 2 && profile) {
      navigate(2);
      return;
    }
    clearSelection();
    if (tab === 0) history.replaceState(null, "", location.pathname);
  }
  async function share() {
    const state = session
      ? "session=" + session.id + "&at=" + cursor
      : cursor
        ? "at=" + cursor
        : profile
          ? "aircraft=" + profile.hex
          : "icao=" + selection.join(",");
    try {
      await navigator.clipboard.writeText(
        location.origin + location.pathname + "?" + state,
      );
      notify("Link copied");
    } catch {
      notify("Clipboard unavailable");
    }
  }
  async function openFlight(f: Flight, at?: number, push = true) {
    navigate(1, push);
    session = f;
    cursor = at ? Math.min(Math.max(at, f.first), f.last) : f.last;
    history.replaceState(null, "", "?session=" + f.id + "&at=" + cursor);
    loadingTrack = true;
    sheet = "peek";
    const c = (sessionRequest = new AbortController());
    try {
      const [points, details] = await Promise.all([
        fullTrack(f.id, c.signal),
        api<Flight>("flights/" + f.id, c.signal),
      ]);
      if (c.signal.aborted) return;
      session = details;
      historyPoints = points;
      selection = [f.hex];
      map?.fit(points);
    } catch {
      if (!c.signal.aborted) playError = true;
    } finally {
      if (!c.signal.aborted) loadingTrack = false;
    }
  }
  function playRange(at?: number) {
    if (!start) start = local((at || now()) - 3600);
    if (!end) end = local((at || now()) + 60);
    if (!(maxTime > minTime)) {
      notify("Choose an end after the start");
      return;
    }
    cursor = at || minTime;
    sheet = "peek";
    playing = !at;
  }
  async function skip() {
    const t = session
      ? historyPoints.find((p) => p.ts > cursor)?.ts
      : (
          await api<{ ts?: number }>("history/next?after=" + cursor).catch(
            () => ({ ts: undefined }),
          )
        ).ts;
    if (t && t <= maxTime) cursor = t;
    else notify("No later observations in range");
  }
  function play() {
    if (cursor >= maxTime) cursor = minTime;
    playing = !playing;
  }
  function route() {
    const p = new URLSearchParams(location.search);
    const id = Number(p.get("session")),
      at = Number(p.get("at"));
    if (id)
      api<Flight>("flights/" + id)
        .then((f) => openFlight(f, at, false))
        .catch(() => notify("Recording unavailable"));
    else if (p.has("aircraft")) openProfile(p.get("aircraft")!, false);
    else if (at) {
      navigate(1, false);
      start = end = "";
      playRange(at);
    } else if (p.has("view"))
      navigate(
        Math.max(
          0,
          tabs.findIndex((t) => t.name.toLowerCase() === p.get("view")),
        ),
        false,
      );
    else if (!p.has("icao") && !p.toString()) {
      if (tab !== 0 || selection.length) navigate(0, false);
    } else if (p.has("icao")) {
      if (tab !== 0) navigate(0, false);
      selection = p.get("icao")!.toLowerCase().split(",");
      isolate = !p.has("noIsolation");
      if (!compact) sheet = "peek";
    }
  }
  let pageController: AbortController;
  async function loadPage(append = false) {
    pageController?.abort();
    const ctl = (pageController = new AbortController());
    failure = false;
    loading = true;
    if (!append) list = [];
    const path =
      tab === 1
        ? "flights"
        : profile
          ? "aircraft/" + profile.hex + "/sessions"
          : "aircraft";
    const ps = new URLSearchParams({ q: query, limit: "50" });
    if (tab === 1 && start) ps.set("start", String(minTime));
    if (tab === 1 && end) ps.set("end", String(maxTime));
    if (append && list.length) ps.set("before", String(list.at(-1)!.id));
    try {
      const r = await api<Page<Flight>>(path + "?" + ps, ctl.signal);
      if (!ctl.signal.aborted) {
        list = [...list, ...r.items];
        more = r.more;
      }
    } catch {
      if (!ctl.signal.aborted) failure = true;
    } finally {
      if (!ctl.signal.aborted) loading = false;
    }
  }
  $effect(() => {
    if (tab !== 1 && tab !== 2) return;
    void query;
    void start;
    void end;
    void profile;
    const timer = setTimeout(() => loadPage(), 160);
    return () => {
      clearTimeout(timer);
      pageController?.abort();
    };
  });
  $effect(() => {
    if (tab !== 1 || session || !cursor) return;
    const chunk = Math.floor(cursor / 600) * 600;
    untrack(() => {
      if (chunk !== requested) requestChunk(chunk);
    });
  });
  let gaps = $state<{ start: number; end: number }[]>([]);
  let worker: Worker,
    requested = -1;
  function requestChunk(chunk: number) {
    if (!worker) return;
    requested = chunk;
    api<{ gaps: { start: number; end: number }[] }>(
      "history/availability?start=" + (chunk - 60) + "&end=" + (chunk + 660),
    )
      .then((r) => {
        if (requested === chunk) gaps = r.gaps;
      })
      .catch(() => {});
    loadingTrack = true;
    playError = false;
    worker.postMessage({ key: chunk, start: chunk - 60, end: chunk + 660 });
  }
  $effect(() => {
    if (!playing || loadingTrack || playError) return;
    const timer = setInterval(() => {
      cursor = Math.min(maxTime, cursor + rate);
      if (cursor >= maxTime) playing = false;
    }, 1000);
    return () => clearInterval(timer);
  });
  $effect(() => {
    for (const [key, value] of Object.entries({
      theme,
      palette: paletteName,
      base,
      units: metric ? "m" : "ft",
      labels: labels ? "yes" : "no",
      scale: String(scale),
      external: external ? "yes" : "no",
      haptics: feedback.enabled ? "yes" : "no",
    }))
      localStorage.setItem("sky." + key, value);
  });
  $effect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.dataset.palette = palette.name;
    root.style.setProperty("--md-sys-color-primary", accent);
    root.style.setProperty("--detail-color", palette.detail);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        getComputedStyle(document.body).backgroundColor,
      );
  });
  async function refreshArchive() {
    try {
      const [health, flights] = await Promise.all([
        api<{ state: string }>("health"),
        api<Page<Flight>>("flights?limit=30"),
      ]);
      archive = health.state;
      recent = flights.items;
      const m: Record<string, Flight> = {};
      for (const f of recent) m[f.hex] ??= f;
      metadata = m;
      if (!overview.length && !live.some(located)) {
        const f = recent.find((f) => f.positions);
        if (f)
          overview = (await api<Page<Point>>("flights/" + f.id + "/track"))
            .items;
      }
    } catch {
      archive = "offline";
    }
  }
  function updateTrail(frame: Aircraft[]) {
    const next: Record<string, Point[]> = {};
    for (const a of frame) {
      const path = trails[a.hex] || [],
        last = path.at(-1);
      next[a.hex] =
        located(a) && (a.lat !== last?.lat || a.lon !== last?.lon)
          ? [...path.slice(-599), a]
          : path;
    }
    trails = next;
  }
  $effect(() => {
    if (tab !== 0 || !selection.length) return;
    const code = selection.at(-1)!;
    const f = metadata[code];
    if (
      !f ||
      !f.positions ||
      now() - f.last > 900 ||
      trails[code]?.some((p) => p.session === f.id)
    )
      return;
    untrack(() => loadTrail(f));
  });
  const attempted = new Set<number>();
  async function loadTrail(f: Flight) {
    if (attempted.has(f.id)) return;
    attempted.add(f.id);
    try {
      const p = await fullTrack(f.id, new AbortController().signal);
      trails = {
        ...trails,
        [f.hex]: [...p, ...(trails[f.hex] || []).filter((t) => t.ts > f.last)],
      };
    } catch {
      attempted.delete(f.id);
    }
  }
  onMount(() => {
    worker = new Playback();
    worker.onmessage = ({ data }) => {
      if (data.key !== requested) return;
      loadingTrack = false;
      playError = !!data.error;
      buffer = data.points || [];
      if (!data.error && !selection.length && buffer.some(located))
        map?.fit(buffer);
    };
    get<string[]>("favorites")
      .then((v) => (saved = v || []))
      .catch(() => {});
    const mq = matchMedia("(prefers-color-scheme: dark)");
    function changed() {
      systemDark = mq.matches;
    }
    mq.addEventListener("change", changed);
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      interval = 1000,
      busy = false;
    json<typeof config>("./sky-config.json")
      .then((c) => (config = { ...config, ...c }))
      .catch(() => {});
    json<{ refresh: number }>("/data/receiver.json")
      .then((r) => (interval = Math.max(1000, r.refresh || 1000)))
      .catch(() => {});
    async function poll() {
      if (stopped || busy) return;
      clearTimeout(timer);
      busy = true;
      const before = performance.now();
      try {
        const frame = await json<Frame>("/data/aircraft.json");
        if (!Array.isArray(frame.aircraft) || !Number.isFinite(frame.now))
          throw Error();
        if (frame.now > lastUpdate || frame.now < lastUpdate - 60) {
          lastUpdate = frame.now;
          live = normalize(frame);
          updateTrail(live);
          if (!queued.size && live.length) void fillMissing(live);
        }
        connected = true;
      } catch {
        connected = false;
      } finally {
        busy = false;
        if (!stopped)
          timer = setTimeout(
            poll,
            document.hidden
              ? 30000
              : connected
                ? Math.max(100, interval - performance.now() + before)
                : 5000,
          );
      }
    }
    function resume() {
      if (!document.hidden) poll();
    }
    document.addEventListener("visibilitychange", resume);
    poll();
    refreshArchive();
    const refresh = setInterval(() => {
      if (!document.hidden) refreshArchive();
    }, 15000);
    const tick = setInterval(() => {
      wall = now();
    }, 1000);
    route();
    return () => {
      stopped = true;
      worker.terminate();
      clearInterval(tick);
      clearInterval(refresh);
      clearTimeout(timer);
      mq.removeEventListener("change", changed);
      document.removeEventListener("visibilitychange", resume);
    };
  });
  async function focusSearch() {
    if (phone.current) sheet = "full";
    await tick();
    search?.focus();
  }
  function shortcuts(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    if (settings || table) return;
    if ((e.metaKey || e.ctrlKey) && key === "k") {
      e.preventDefault();
      void focusSearch();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (
      e.defaultPrevented ||
      (e.target as Element)?.closest("md-select-option")
    )
      return;
    if (key === "escape") {
      if (filters) filters = false;
      else if (phone.current && sheet !== "hidden") setSheet("hidden", true);
      else close();
      return;
    }
    if (
      (e.target as Element)?.matches(
        "input,select,textarea,md-slider,md-outlined-text-field,md-outlined-select",
      )
    )
      return;
    if (key === "/") {
      e.preventDefault();
      void focusSearch();
    }
    if (key === "l") labels = !labels;
    if (key === "m") multi = !multi;
    if (key === "f" && selected) follow = !follow;
    if (key === "t") allTracks = !allTracks;
    if (key === "?") settings = true;
    if (["q", "e", "w", "a", "s", "d"].includes(key)) map?.move(key);
  }
  let workspaceHeight = $state(0),
    playerHeight = $state(0);
  const player = $derived(cursor ? playerHeight + 8 : 0);
  const peek = $derived(
    Math.min(
      workspaceHeight * 0.38,
      Math.max(128, workspaceHeight - player - 190),
    ),
  );
  const covered = $derived(
    phone.current && sheet === "peek" ? peek + player : 0,
  );
  const tilePhotos = $derived(
    config.photos && external && !(phone.current && sheet === "hidden"),
  );
  let opener = $state<HTMLButtonElement>(),
    grip = $state<HTMLButtonElement>(),
    hideButton = $state<HTMLButtonElement>();
  $effect(() => {
    if (phone.current && grip) return dragSheet(grip, setSheet, toggleSheet);
  });
  $effect(() => {
    if (phone.current && opener)
      return dragSheet(opener, setSheet, toggleSheet);
  });
  $effect(() => {
    if (phone.current && hideButton)
      return dragSheet(hideButton, setSheet, () => setSheet("hidden"));
  });
  function toggleSheet(focus = false) {
    if (expanded) setSheet("hidden", focus);
    else if (sheet === "hidden" && (cursor || selected))
      setSheet("peek", focus);
    else setSheet("full", focus);
  }
  async function setSheet(position: SheetPosition, focus = false) {
    sheet = position;
    if (focus) {
      await tick();
      (position === "hidden" ? opener : grip)?.focus({ preventScroll: true });
    }
  }
  let width = $state(
    Math.max(300, Math.min(520, Number(pref("width", "360")))),
  );
  function resize(e: PointerEvent) {
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
  }
  function drag(e: PointerEvent) {
    if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId))
      return;
    width = Math.max(300, Math.min(520, innerWidth - 345, e.clientX - 20));
    localStorage.setItem("sky.width", String(width));
  }
</script>

<svelte:window
  onkeydown={shortcuts}
  onpopstate={route}
  onclickcapture={tapFeedback}
/>
<Tip />
<header>
  <button class="brand" onclick={() => navigate(0)}>
    <md-ripple></md-ripple>
    <img alt="" src="./sky-flight.svg" /><b>{config.name}</b>
  </button>
  <nav aria-label="Main navigation">
    {#each tabs as item, i}
      <button
        class={["", { active: tab === i }]}
        aria-current={tab === i ? "page" : undefined}
        onclick={() => navigate(i)}
      >
        <md-ripple></md-ripple><span class="tab-icon">
          <Symbol name={item.icon} filled={tab === i} />
        </span>{item.name}
      </button>
    {/each}
  </nav>
  <div class="actions">
    <button
      aria-label="Toggle theme"
      data-tip="Toggle theme"
      onclick={() => (theme = dark ? "light" : "dark")}
    >
      <md-ripple></md-ripple>
      {#if dark}<Symbol name="light_mode" />{:else}<Symbol
          name="dark_mode"
        />{/if}
    </button>
    <button
      aria-label="Settings"
      data-tip="Settings"
      onclick={() => (settings = true)}
    >
      <md-ripple></md-ripple>
      <Symbol name="settings" />
    </button>
  </div>
</header>

{#if tab === 3}
  {#await import("./Stats.svelte") then mod}<mod.default {metric} />{/await}
{:else}
  <main
    class={["workspace", { replaying: !!cursor }]}
    bind:clientHeight={workspaceHeight}
    data-sheet={sheet}
    style:--covered={covered + "px"}
    style:--player={player + "px"}
    style:--peek={peek + "px"}
    style:--wide={width + "px"}
  >
    <div class="mapWindow" inert={phone.current && expanded}>
      {#await mapModule}
        <md-linear-progress
          class="mapProgress"
          indeterminate
          aria-label="Loading map"
        ></md-linear-progress>
      {:then mod}
        <mod.default
          bind:this={map}
          planes={visible}
          {paths}
          {selection}
          {select}
          bind:follow
          bind:labels
          bind:base
          {scale}
          {dark}
          {accent}
          compact={sideHidden}
          {covered}
          center={config.center}
          zoom={Number(params.get("zoom")) || config.zoom}
          {overview}
        />
      {:catch}<p class="mapError">Map unavailable</p>{/await}
    </div>
    {#if !sideHidden}
      <section
        id="flight-panel"
        class={["panel surface", { expanded }]}
        inert={phone.current && sheet === "hidden"}
      >
        <button
          class="resizer"
          aria-label="Resize aircraft panel"
          data-tip="Resize aircraft panel"
          onpointerdown={resize}
          onpointermove={drag}
          ondblclick={() => (width = 360)}
          onkeydown={(e) => {
            if (e.key === "ArrowLeft") width = Math.max(300, width - 20);
            if (e.key === "ArrowRight") width = Math.min(520, width + 20);
          }}
        ></button>
        <div class="sheet-bar">
          <button
            class="grip"
            bind:this={grip}
            aria-label={expanded ? "Show map" : "Expand panel"}
            aria-expanded={expanded}
            onclick={(e) => toggleSheet(e.detail === 0)}
          >
            {#if expanded}<Symbol name="expand_circle_down" size={20} />Show map
            {:else}<span class="handle"></span>{/if}
          </button>
          {#if !expanded}
            <button
              class="hide-sheet"
              bind:this={hideButton}
              aria-label="Hide panel"
              onclick={(e) => setSheet("hidden", e.detail === 0)}
            >
              <Symbol name="expand_circle_down" size={22} />
            </button>
          {/if}
        </div>
        <div class={["scroll", { hasDetail: !!selected }]}>
          {#if selected}
            {#key selected.hex}
              <Detail
                a={selected}
                points={tab === 0
                  ? trails[selected.hex] || []
                  : session
                    ? paths[0]
                    : buffer.filter(
                        (p) => p.hex === selected?.hex && p.ts <= cursor,
                      )}
                {metric}
                back={close}
                bind:follow
                bind:isolate
                toggle={() => toggleSaved(selected!.hex)}
                saved={saved.includes(selected.hex)}
                {share}
                photos={config.photos && external}
                routes={config.routes && external}
                live={tab === 0}
                stale={tab === 0 && status !== "Connected"}
                profile={() => openProfile(selected!.hex)}
              />
            {/key}
            {#if session?.events?.length}<details>
                <summary>Recorded events</summary>{#each session.events as e}<p>
                    {clock(e.ts)} / {e.kind}
                    {e.detail || ""}
                  </p>{/each}
              </details>{/if}
          {:else if session}
            <button class="text" onclick={close}>
              <md-ripple></md-ripple><Symbol name="arrow_back" />History
            </button>
            <h1>{session.flight || session.hex}</h1>
            <p>
              {loadingTrack
                ? "Loading track..."
                : playError
                  ? "Recording unavailable"
                  : !session.positions
                    ? "No position received"
                    : "No observation at this time"}
            </p>
          {:else if profile}
            <div class="flex items-center justify-between">
              <button class="text" onclick={close}>
                <md-ripple></md-ripple>
                <Symbol name="arrow_back" />Directory
              </button><button
                aria-label="Copy link"
                data-tip="Copy link"
                onclick={share}
              >
                <md-ripple></md-ripple>
                <Symbol name="share" />
              </button><button
                aria-label="Save aircraft"
                data-tip="Save aircraft"
                onclick={() => toggleSaved(profile!.hex)}
              >
                <md-ripple></md-ripple>
                <Symbol name="star" filled={saved.includes(profile.hex)} />
              </button>
            </div>
            <AircraftImage a={profile} photos={config.photos && external} />
            <h1>{profile.reg || profile.hex.toUpperCase()}</h1>
            <p>{profile.model || profile.type} / {profile.hex.toUpperCase()}</p>
            <p>
              {[profile.operator, country(profile.hex)]
                .filter(Boolean)
                .join(" / ")}
            </p>
            <div class="metrics">
              {#each [["Sightings", profile.sightings], ["Longest session", fmt(profile.longest) + " s"], ["Highest altitude", alt(profile.highest, metric)], ["Fastest speed", speed(profile.fastest, metric)]] as pair}<div>
                  <small>{pair[0]}</small><strong>{pair[1]}</strong>
                </div>{/each}
            </div>
            <p>First seen {clock(profile.first, true)}</p>
            <p>Last seen {clock(profile.last, true)}</p>
            <h3>Sessions per active day</h3>
            <div class="bars mini">
              {#each [...(profile.frequency || [])].reverse() as d}<div
                  title={new Date(d.ts * 1000).toISOString().slice(0, 10) +
                    " / " +
                    d.count}
                  style:height={(100 * d.count) /
                    Math.max(...profile.frequency!.map((x) => x.count)) +
                    "%"}
                ></div>{/each}
            </div>
            <h2>Sightings</h2>
          {:else}
            <div class="panelHeading">
              <h1>
                {["Live aircraft", "Flight history", "Aircraft directory"][tab]}
              </h1>
              {#if tab === 0}<span class="count">{visible.length}</span><button
                  class="ml-auto"
                  aria-label="Aircraft table"
                  data-tip="Aircraft table"
                  onclick={() => (table = true)}
                >
                  <md-ripple></md-ripple>
                  <Symbol name="table_rows" />
                </button>{/if}
            </div>
            <div class="search-row">
              <div class="search">
                <Symbol name="search" /><input
                  type="search"
                  aria-label="Search aircraft"
                  bind:this={search}
                  bind:value={query}
                  placeholder={tab === 2 ? "Search aircraft" : "Search flights"}
                  onfocus={() => (sheet = "full")}
                />{#if !query}<kbd>/</kbd>{/if}
              </div>
              {#if tab === 0}<button
                  class={[
                    "soft",
                    {
                      active:
                        filters ||
                        military ||
                        minimum != null ||
                        maximum != null ||
                        !!source ||
                        !!squawk,
                    },
                  ]}
                  aria-label="Filters"
                  data-tip="Filters"
                  aria-expanded={filters}
                  onclick={() => {
                    filters = !filters;
                    sheet = "full";
                  }}
                >
                  <md-ripple></md-ripple>
                  <Symbol name="tune" filled={filters} />
                </button>{/if}
            </div>
            {#if tab === 0}
              {#if filters}<div class="filters">
                  <div class="flex gap-2">
                    <md-outlined-text-field
                      type="number"
                      label="Min ft"
                      aria-label="Minimum altitude in feet"
                      value={String(minimum ?? "")}
                      oninput={(e: Event) => (minimum = altitudeValue(e))}
                    ></md-outlined-text-field><md-outlined-text-field
                      type="number"
                      label="Max ft"
                      aria-label="Maximum altitude in feet"
                      value={String(maximum ?? "")}
                      oninput={(e: Event) => (maximum = altitudeValue(e))}
                    ></md-outlined-text-field>
                  </div>
                  <div class="flex gap-2">
                    <Choice
                      label="Source"
                      bind:value={source}
                      options={[
                        ["", "All"],
                        ["adsb", "ADS-B"],
                        ["mlat", "MLAT"],
                        ["tisb", "TIS-B"],
                        ["modeS", "Mode S"],
                      ]}
                    />
                    <md-outlined-text-field
                      label="Squawk"
                      aria-label="Squawk"
                      inputmode="numeric"
                      maxlength={4}
                      value={squawk}
                      oninput={(e: Event) => (squawk = filterValue(e))}
                    ></md-outlined-text-field>
                  </div>
                  <Toggle box label="Military only" bind:checked={military} />
                  <Toggle box label="Select multiple" bind:checked={multi} />
                  <Toggle
                    box
                    label="Show all trails"
                    bind:checked={allTracks}
                  />
                  <button class="link" onclick={resetFilters}>
                    <md-ripple></md-ripple>
                    Clear filters
                  </button>
                </div>{/if}
              <div class="chips" role="group" aria-label="Aircraft list">
                <!-- Material Web delegates keyboard interaction to its internal native button. -->
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <md-filter-chip
                  label="All aircraft"
                  selected={!savedOnly}
                  onclick={(e: MouseEvent) => {
                    if (!savedOnly) e.preventDefault();
                    savedOnly = false;
                  }}
                ></md-filter-chip>
                <!-- Material Web delegates keyboard interaction to its internal native button. -->
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <md-filter-chip
                  label="Saved"
                  selected={savedOnly}
                  onclick={(e: MouseEvent) => {
                    if (savedOnly) e.preventDefault();
                    savedOnly = true;
                  }}
                >
                  <span slot="icon"><Symbol name="star" size={18} /></span>
                </md-filter-chip>
              </div>
              {#if status === "Disconnected" || status === "Delayed"}<p
                  role="alert"
                  class="alert"
                >
                  Waiting for fresh receiver data. Last update {lastUpdate
                    ? clock(lastUpdate)
                    : "unavailable"}.
                </p>{/if}
              {#if selection.length}<button
                  class="link"
                  onclick={clearSelection}
                >
                  <md-ripple></md-ripple>
                  Clear selection ({selection.length})
                </button>{/if}
              {#each visible.slice(0, shown) as a (a.hex)}
                <AircraftTile
                  {a}
                  kind="live"
                  photos={tilePhotos}
                  open={() => select(a)}
                  title={a.flight || a.hex.toUpperCase()}
                  subtitle={[a.reg || a.hex.toUpperCase(), a.type]
                    .filter(Boolean)
                    .join(" ")}
                  primary={alt(a.alt, metric)}
                  secondary={speed(a.gs, metric)}
                />
              {:else}
                <div class="empty">
                  <div class="radar"><Symbol name="radar" size={26} /></div>
                  {#if !live.length && !savedOnly && !query}<h2>
                      {status === "Connected"
                        ? "All quiet right now"
                        : "Waiting for aircraft"}
                    </h2>
                    <p>
                      {status === "Connected"
                        ? "New flights will appear here as soon as the receiver picks them up."
                        : "Checking your local receiver."}
                    </p>
                  {:else}<h2>
                      {savedOnly ? "No saved aircraft in range" : "No matches"}
                    </h2>
                    <button class="link" onclick={resetFilters}>
                      <md-ripple></md-ripple>
                      Show all aircraft
                    </button>{/if}
                </div>
              {/each}
              {#if shown < visible.length}<button
                  class="soft w-full"
                  onclick={() => (shown += 60)}
                >
                  <md-ripple></md-ripple>
                  Show more aircraft
                </button>{/if}
              {#if savedOnly}{#each saved as code (code)}
                  <AircraftTile
                    a={{ hex: code, ts: 0 }}
                    kind="saved"
                    photos={tilePhotos}
                    open={() => openProfile(code)}
                    title={code.toUpperCase()}
                    subtitle="Saved aircraft"
                    primary=""
                    secondary=""
                  />
                {/each}{/if}
              <div class="sectionBar">
                <h2><Symbol name="history" />Recent flights</h2>
                <button class="link" onclick={() => navigate(1)}>
                  <md-ripple></md-ripple>
                  View all
                </button>
              </div>
              {#each recent
                .filter((f) => matches(f, query))
                .slice(0, 5) as f (f.id)}{@render flightRow(f)}{:else}<p>
                  {archive === "offline"
                    ? "Archive unavailable"
                    : "No recent recordings"}
                </p>{/each}
            {:else if tab === 1}
              <div class="dateRange">
                <label>
                  From<input type="datetime-local" bind:value={start} />
                </label>
                <label>
                  Until<input type="datetime-local" bind:value={end} />
                </label>
              </div>
              <!-- Material Web delegates keyboard interaction to its internal native button. -->
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <md-filled-button class="w-full" onclick={() => playRange()}>
                <span slot="icon">
                  <Symbol name="play_arrow" filled size={18} />
                </span>Replay {start || end ? "time range" : "last hour"}
              </md-filled-button>
              <h3>Recorded flights</h3>
            {:else}
              <p>Aircraft detected by this receiver, newest first.</p>
            {/if}
          {/if}

          {#if (tab === 2 || tab === 1) && !session && !selected}
            {#each list as f (f.id)}
              {#if tab === 2 && !profile}
                <AircraftTile
                  a={f}
                  kind="directory"
                  photos={tilePhotos}
                  open={() => openProfile(f.hex)}
                  title={f.reg || f.hex.toUpperCase()}
                  subtitle={(f.type || "Unknown type") +
                    " / " +
                    f.hex.toUpperCase()}
                  primary={String(f.sightings)}
                  secondary={f.sightings === 1 ? "Session" : "Sessions"}
                />
              {:else}{@render flightRow(f)}{/if}
            {:else}
              {#if !loading && !failure}<div class="empty">
                  <Symbol name="search" />
                  <h2>No matching records</h2>
                </div>{/if}
            {/each}
            {#if failure}<button class="link" onclick={() => loadPage()}>
                <md-ripple></md-ripple>
                Archive unavailable. Retry
              </button>
            {:else if loading}<md-linear-progress
                indeterminate
                aria-label="Loading archive"
              ></md-linear-progress>
            {:else if more}<button
                class="soft w-full"
                onclick={() => loadPage(true)}
              >
                <md-ripple></md-ripple>
                Load more
              </button>{/if}
          {/if}
        </div>
      </section>
    {/if}
    <button
      class="show-sheet surface"
      bind:this={opener}
      aria-label="Show panel"
      aria-controls="flight-panel"
      aria-expanded="false"
      onclick={(e) => toggleSheet(e.detail === 0)}
    >
      <md-ripple></md-ripple>
      {#if cursor}
        <Symbol name={playing ? "play_arrow" : "history"} size={20} />
        Playback {clock(cursor)}
      {:else if selected}
        <Symbol name="flight" size={20} />{selected.flight ||
          selected.reg ||
          selected.hex.toUpperCase()}
      {:else if tab === 0}
        Live aircraft <span class="badge">{visible.length}</span>
      {:else}
        {tab === 1 ? "Flight history" : "Aircraft directory"}
      {/if}
      <Symbol name="chevron_right" size={20} style="transform:rotate(-90deg)" />
    </button>
    <button
      aria-label="Toggle side panel"
      data-tip="Toggle side panel"
      class={["surface collapseBtn", { closed: compact }]}
      onclick={() => (compact = !compact)}
    >
      <md-ripple></md-ripple>
      {#if compact}<Symbol name="left_panel_open" />{:else}<Symbol
          name="chevron_left"
        />{/if}
    </button>
    {#if cursor}
      <div
        class="timeline surface"
        bind:offsetHeight={playerHeight}
        inert={phone.current && sheet === "hidden"}
      >
        <div class="flex justify-between items-center gap-2">
          <span class="badge recorded">Playback</span>
          <b>{clock(cursor, true)}</b>
          <button class="link" onclick={() => navigate(0)}>
            <md-ripple></md-ripple>Return live
          </button>
        </div>
        <Slider
          label="Replay time"
          min={minTime}
          max={maxTime}
          bind:value={cursor}
        />
        <div class="playback-actions">
          <button
            aria-label={playing ? "Pause" : "Play"}
            data-tip={playing ? "Pause" : "Play"}
            class="primary"
            disabled={loadingTrack || playError}
            onclick={play}
          >
            <md-ripple></md-ripple>
            {#if playing}<Symbol name="pause" />{:else}<Symbol
                name="play_arrow"
              />{/if}
          </button>
          <select aria-label="Replay speed" bind:value={rate}>
            {#each [1, 5, 10, 60] as n}<option value={n}>{n}x</option>{/each}
          </select>
          <small>
            {playError
              ? "Unavailable"
              : loadingTrack
                ? "Loading"
                : !session &&
                    gaps.some((g) => g.start < cursor && cursor < g.end)
                  ? "Recording gap"
                  : !current.length
                    ? "No observations"
                    : current.length + " aircraft"}
          </small>
          <button
            aria-label="Next observation"
            data-tip="Next observation"
            onclick={skip}
          >
            <md-ripple></md-ripple>
            <Symbol name="chevron_right" />
          </button>
          <button
            aria-label="Copy replay link"
            data-tip="Copy replay link"
            onclick={share}
          >
            <md-ripple></md-ripple><Symbol name="share" />
          </button>
        </div>
      </div>
    {:else}
      <div class="legend surface">
        <span>Altitude ({metric ? "m" : "ft"})</span>
        <div>
          <div class="ramp"></div>
          <div class="flex justify-between">
            <small>0</small><small>{metric ? "6k" : "20k"}</small><small>
              {metric ? "12k+" : "40k+"}
            </small>
          </div>
        </div>
      </div>
    {/if}
  </main>
{/if}
{#snippet flightRow(f: Flight)}
  <AircraftTile
    a={f}
    kind="flight"
    photos={tilePhotos}
    open={() => openFlight(f)}
    title={f.flight || f.hex.toUpperCase()}
    subtitle={[f.reg || f.hex.toUpperCase(), f.type].filter(Boolean).join(" ")}
    primary={clock(f.last)}
    secondary={new Date(f.last * 1000).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })}
  />
{/snippet}
<Dialog.Root bind:open={settings}>
  <Dialog.Portal>
    <Dialog.Overlay class="shade" />
    <Dialog.Content class="modal surface">
      <div class="flex justify-between items-center">
        <Dialog.Title>Settings</Dialog.Title><Dialog.Close
          aria-label="Close settings"
        >
          <Symbol name="close" />
        </Dialog.Close>
      </div>
      <Dialog.Description>Personalize Sky on this device.</Dialog.Description>
      <Choice
        label="Appearance"
        bind:value={theme}
        options={[
          ["system", "System"],
          ["light", "Light"],
          ["dark", "Dark"],
        ]}
      />
      <Palette bind:value={paletteName} {dark} />
      <Choice
        label="Units"
        bind:value={metric}
        options={[
          [false, "Feet and knots"],
          [true, "Metric"],
        ]}
      />
      <div class="size-control">
        Aircraft size<Slider
          label="Aircraft size"
          min={0.6}
          max={1.6}
          step={0.1}
          bind:value={scale}
        />
      </div>
      <Toggle label="Flight labels" bind:checked={labels} />
      {#if hasHaptics}
        <Toggle
          label={nativeSwitch ? "Switch haptics" : "Haptic feedback"}
          bind:checked={feedback.enabled}
        />
      {/if}
      <Toggle label="Aircraft photos and routes" bind:checked={external} />
      <small>
        Sky looks up visible aircraft photos on Planespotters. Selecting a live
        flight can send its callsign to ADSBdb for route details.
      </small>
      <button
        class="soft"
        onclick={() =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : document.documentElement.requestFullscreen()}
      >
        <md-ripple></md-ripple>
        <Symbol name="fullscreen" />Fullscreen
      </button>
      <h3>Receiver</h3>
      <p>{status} / Archive {archive}</p>
      <details>
        <summary>Keyboard shortcuts</summary>
        <p>
          Search with / or Ctrl+K. Use WASD to pan, Q and E to zoom, L for
          labels, M for multiple selection, T for trails, F to follow, and
          Escape to close.
        </p>
      </details>
      <details>
        <summary>About Sky</summary>
        <p>
          Sky is built on tar1090 by Matthias Wirth and contributors. This
          receiver uses stream1090, readsb and tar1090-db. GPL v2 or later.
        </p>
        <p class="credits">
          Maps by <a href="https://openfreemap.org/">OpenFreeMap</a>, rendered
          with
          <a href="https://maplibre.org/">MapLibre</a>. Tiles &copy;
          <a href="https://openmaptiles.org/">OpenMapTiles</a>. Data &copy;
          <a href="https://www.openstreetmap.org/copyright">
            OpenStreetMap contributors
          </a>
          under the Open Database License.
        </p>
        <a class="link" href="https://github.com/advnpzn/tar1090">
          Project repository
        </a>
      </details>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
<Dialog.Root bind:open={table}>
  <Dialog.Portal>
    <Dialog.Overlay class="shade" /><Dialog.Content class="surface modal wide">
      <div class="flex items-center justify-between">
        <Dialog.Title>Tracked aircraft</Dialog.Title><Dialog.Close
          aria-label="Close table"
        >
          <Symbol name="close" />
        </Dialog.Close>
      </div>
      <Dialog.Description>Choose a row to inspect a flight.</Dialog.Description>
      {#await import("./TrafficTable.svelte") then module}<module.default
          rows={visible}
          {select}
        />{/await}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
{#if toast}<div class="toast" role="status">
    {toast}<button aria-label="Dismiss" onclick={() => (toast = "")}>
      <md-ripple></md-ripple><Symbol name="close" />
    </button>
  </div>{/if}
