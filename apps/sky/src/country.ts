// Reuse the fork's ICAO allocation table without running legacy scripts.
import source from "../../../html/flags.js?raw";
const ranges = Array.from(
  source.matchAll(
    /start: (0x[\da-f]+), end: (0x[\da-f]+), country: "([^"]+)"/gi,
  ),
  (m) => ({ from: Number(m[1]), to: Number(m[2]), name: m[3] }),
);
export function country(hex: string) {
  const value = parseInt(hex, 16);
  return ranges.find((r) => value >= r.from && value <= r.to)?.name;
}
