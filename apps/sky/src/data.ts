export interface Point {
  ts: number;
  session?: number;
  lat?: number | null;
  lon?: number | null;
  alt?: number | "ground" | null;
  gs?: number;
  track?: number;
  rate?: number;
  squawk?: string;
  source?: string;
  rssi?: number;
}
export interface Aircraft extends Point {
  hex: string;
  flight?: string;
  operator?: string;
  type?: string;
  reg?: string;
  model?: string;
  military?: number;
  seen?: number;
  seen_pos?: number;
  messages?: number;
  emergency?: string;
  nav_altitude_mcp?: number;
}
export interface Flight extends Aircraft {
  id: number;
  first: number;
  last: number;
  positions: number;
  sightings: number;
  highest?: number;
  fastest?: number;
  longest?: number;
  frequency?: { ts: number; count: number }[];
  events?: { ts: number; kind: string; detail?: string }[];
}
export interface Page<T> {
  items: T[];
  more: boolean;
}
export interface Frame {
  now: number;
  aircraft: (Aircraft & {
    alt_baro?: number | "ground";
    alt_geom?: number;
    baro_rate?: number;
    mlat?: string[];
    tisb?: string[];
  })[];
}
export type Located = { lat: number; lon: number };
export function located(p: Point): p is Point & Located {
  return (
    p.lat != null &&
    p.lon != null &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lon) <= 180
  );
}
export const now = () => Math.floor(Date.now() / 1000);
export const fmt = (v?: number | null) =>
  v == null ? "N/A" : Math.round(v).toLocaleString("en-US");
export const alt = (a: Point["alt"], metric = false) =>
  a === "ground"
    ? "Ground"
    : a == null
      ? "Unknown"
      : fmt(metric ? a * 0.3048 : a) + (metric ? " m" : " ft");
export const speed = (v?: number, metric = false) =>
  v == null
    ? "Unknown"
    : fmt(metric ? v * 1.852 : v) + (metric ? " km/h" : " kt");
export function clock(ts: number, date = false) {
  return new Date(ts * 1000).toLocaleString("en-GB", {
    ...(date ? { day: "numeric", month: "short", year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
export function day(ts: number) {
  let d = new Date(ts * 1000);
  return new Date((ts - d.getTimezoneOffset() * 60) * 1000)
    .toISOString()
    .slice(0, 10);
}
export function local(ts: number) {
  return day(ts) + "T" + clock(ts).slice(0, 5);
}
export function matches(a: Aircraft, q: string) {
  const s = q.trim().toLowerCase();
  return (
    !s ||
    [a.hex, a.flight, a.reg, a.type, a.model, a.operator].some((v) =>
      v?.toLowerCase().includes(s),
    )
  );
}
export function normalize(f: Frame): Aircraft[] {
  return f.aircraft
    .filter((a) => a.hex && (a.seen ?? 0) < 60)
    .map((a) => ({
      ...a,
      flight: a.flight?.trim(),
      ts: Math.floor(f.now),
      alt: a.alt_baro ?? a.alt_geom,
      rate: a.baro_rate,
      source: a.mlat?.includes("lat")
        ? "mlat"
        : a.tisb?.includes("lat")
          ? "tisb"
          : a.type || "adsb",
      type: undefined,
      ...((a.seen_pos ?? 0) > 60 ? { lat: null, lon: null } : {}),
    }));
}
// The LAN app and its playback worker share /tar1090/. The public preview
// and production UI both use the receiver at the origin root.
const receiver = globalThis.location?.pathname.startsWith("/tar1090/")
  ? "/tar1090"
  : "";
export class HttpError extends Error {
  constructor(readonly status: number) {
    super("Unavailable " + status);
  }
}
export async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url.startsWith("/") ? receiver + url : url, {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(9000)])
      : AbortSignal.timeout(9000),
    cache: "no-store",
  });
  if (!r.ok) throw new HttpError(r.status);
  return r.json();
}
export const api = <T>(url: string, signal?: AbortSignal) =>
  json<T>("/api/v1/" + url, signal);
export async function fullTrack(id: number, signal: AbortSignal) {
  const points: Point[] = [];
  do {
    const p = await api<Page<Point>>(
      "flights/" + id + "/track?after=" + (points.at(-1)?.ts || 0),
      signal,
    );
    points.push(...p.items);
    if (!p.more) break;
  } while (!signal.aborted);
  return points;
}
export function color(a: Point["alt"]) {
  if (a == null || a === "ground") return "#64748b";
  return a < 5000
    ? "#d97706"
    : a < 15000
      ? "#069769"
      : a < 25000
        ? "#0395bd"
        : a < 35000
          ? "#1265ea"
          : "#8544da";
}
export function replayAt(points: Aircraft[], ts: number) {
  const m = new Map<string, Aircraft>();
  for (const p of points) {
    if (p.ts > ts) break;
    if (ts - p.ts <= 60) m.set(p.hex, p);
  }
  return [...m.values()];
}

// The local tar1090 database uses compressed JSON shards with .js suffixes.
type Shard = Record<string, (string | null)[]>;
const shards = new Map<string, Promise<Shard>>();
let version: Promise<{ databaseVersion: string }> | undefined;
export async function lookup(hex: string) {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return;
  const key = hex.toUpperCase();
  version ??= json<{ databaseVersion: string }>("/version.json").catch((e) => {
    version = undefined;
    throw e;
  });
  const { databaseVersion } = await version;
  for (let depth = 1; depth <= 6; depth++) {
    const prefix = key.slice(0, depth);
    if (!shards.has(prefix)) {
      if (shards.size >= 20) shards.delete(shards.keys().next().value!);
      const request = fetch(
        receiver + "/db-" + databaseVersion + "/" + prefix + ".js",
        {
          signal: AbortSignal.timeout(5000),
        },
      )
        .then((r) => r.json() as Promise<Shard>)
        .catch((e) => {
          shards.delete(prefix);
          throw e;
        });
      shards.set(prefix, request);
    }
    const data = await shards.get(prefix)!;
    const row = data[key.slice(depth)];
    if (row)
      return {
        reg: row[0] || undefined,
        type: row[1] || undefined,
        military: Number(row[2]?.startsWith("1")),
        model: row[3] || undefined,
      };
    if (!data.children?.includes(key.slice(0, depth + 1))) return;
  }
}
