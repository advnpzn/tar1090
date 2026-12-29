// Compare first visible aircraft rows using the same local JSON and cold browser contexts.
import { chromium } from "@playwright/test";
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: ["--disable-webgl"],
});
try {
  for (const count of [50, 500, 2000]) {
    for (const [name, url] of [
      ["tar1090", process.env.TAR1090_URL || "http://127.0.0.1/tar1090/"],
      ["Sky", "http://127.0.0.1:8504/next/"],
    ]) {
      const results = [];
      for (let i = 0; i < 3; i++) {
        const p = await b.newPage();
        const aircraft = Array.from({ length: count }, (_, i) => ({
          hex: (0x800001 + i).toString(16),
          lat: 12 + i / 10000,
          lon: 79,
          alt_baro: 30000,
          gs: 400,
          flight: "TST" + (100 + i),
          track: 150,
          seen: 0,
          seen_pos: 0.1,
          messages: 5,
          rssi: -22,
          mlat: [],
          tisb: [],
        }));
        await p.route("**/*", (r) => {
          const { hostname, pathname } = new URL(r.request().url());
          if (hostname !== "127.0.0.1") return r.abort();
          if (pathname.endsWith("/data/aircraft.json"))
            return r.fulfill({
              json: { now: Date.now() / 1000, messages: 5000, aircraft },
            });
          return r.continue();
        });
        await p.goto(url, { waitUntil: "domcontentloaded" });
        if (name === "tar1090" && (await p.title()) === "Sky") {
          throw new Error(
            "Set TAR1090_URL to a local stock tar1090 instance for comparison.",
          );
        }
        try {
          await p
            .locator(
              name === "Sky"
                ? '.panel .row:has-text("TST100")'
                : 'tr[id="800001"]',
            )
            .first()
            .waitFor({ timeout: 9000 });
          results.push(await p.evaluate(() => Math.round(performance.now())));
        } catch {
          console.log(
            name,
            "no row",
            (await p.locator("body").innerText()).slice(0, 110),
          );
          await p.close();
          break;
        }
        await p.close();
      }
      console.log(name, count, "aircraft, milliseconds", results);
    }
  }
} finally {
  await b.close();
}
