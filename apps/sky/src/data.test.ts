import { expect, it } from "vitest";
import { normalize, replayAt, located, alt, matches } from "./data";
it("preserves missing positions, zero coordinates and ground state", () => {
  const [a, b] = normalize({
    now: 8,
    aircraft: [
      {
        hex: "abc123",
        ts: 1,
        lat: 0,
        lon: 0,
        alt_baro: "ground",
        flight: "SVA822  ",
      },
      { hex: "abc125", ts: 1, lat: 2, lon: 3, seen_pos: 89 },
    ],
  });
  expect(located(a)).toBe(true);
  expect(located(b)).toBe(false);
  expect(alt(a.alt)).toBe("Ground");
  expect(matches(a, "sva")).toBe(true);
});
it("never shows future or expired positions", () => {
  const pts = [
    { hex: "abc123", ts: 80 },
    { hex: "abc123", ts: 99 },
  ];
  expect(replayAt(pts, 90)).toEqual([pts[0]]);
  expect(replayAt(pts, 100)).toEqual([pts[1]]);
  expect(replayAt(pts, 200)).toEqual([]);
});
import { country } from "./country";
it("identifies assigned ICAO ranges", () => {
  expect(country("8013fd")).toBe("India");
  expect(country("~8013fd")).toBeUndefined();
});
