import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import AxeBuilder from "@axe-core/playwright";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4189, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--disable-webgl"],
});
try {
  const context = await browser.newContext();
  const p = await context.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  let frame = 0,
    count = 50,
    started = Math.floor(Date.now() / 1000);
  await context.route("**/*", (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== "127.0.0.1") return route.abort();
    if (pathname.endsWith("sky-config.json"))
      return route.fulfill({ json: { photos: false, routes: false } });
    if (pathname === "/data/receiver.json")
      return route.fulfill({ json: { refresh: 1000 } });
    if (pathname === "/data/aircraft.json") {
      frame++;
      return route.fulfill({
        json: {
          now: started + frame,
          aircraft: Array.from({ length: count }, (_, i) => ({
            hex: (0x800001 + i).toString(16),
            lat: 12 + i / 1000,
            lon: 79,
            alt_baro: 30000 + frame,
            gs: 400,
            flight: "TST" + (100 + i),
            type: i ? "adsb_icao" : "modeS",
            track: 150,
          })),
        },
      });
    }
    if (pathname.startsWith("/api/"))
      return route.fulfill({ status: 503, json: { detail: "Offline" } });
    return route.continue();
  });
  await p.goto("http://127.0.0.1:4189/");
  await expect(p).toHaveTitle("Sky");
  await expect(p.locator("header")).not.toContainText(
    /Receiver online|by advnpzn/i,
  );
  await expect(p.locator(".count")).toHaveText("50");
  await expect(p.getByText(/Map unavailable/)).toBeVisible();
  await p.getByRole("button", { name: "Filters", exact: true }).click();
  const filters = p.locator(".filters");
  await filters.locator("md-outlined-select").click();
  await filters
    .locator("md-select-option")
    .filter({ hasText: "ADS-B" })
    .click();
  await expect(p.locator(".count")).toHaveText("49");
  await filters.getByRole("spinbutton").first().fill("40000");
  await expect(p.locator(".count")).toHaveText("0");
  await filters.getByRole("button", { name: "Clear filters" }).click();
  await expect(p.locator(".count")).toHaveText("50");
  await p.getByRole("button", { name: "Filters", exact: true }).click();
  await p.getByText("TST100", { exact: true }).click();
  const value = await p.locator(".metrics strong").first().innerText();
  await expect(p.locator(".metrics strong").first()).not.toHaveText(value);
  await p.getByRole("button", { name: "Save aircraft", exact: true }).click();
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Saved", exact: true }).click();
  await expect(p.locator(".count")).toHaveText("1");
  await p.getByRole("button", { name: "All aircraft", exact: true }).click();
  await p.getByRole("button", { name: "Aircraft table", exact: true }).click();
  await expect(p.locator("tbody tr")).toHaveCount(50);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(p.getByText("Keyboard shortcuts")).toBeVisible();
  await expect(p.getByRole("radio", { name: "Violet" })).toBeChecked();
  async function checkPalettes() {
    const colors = new Set();
    for (const name of ["Violet", "Blue", "Green", "Amber", "Rose", "Teal"]) {
      const radio = p.getByRole("radio", { name, exact: true });
      await radio.check();
      await expect(p.locator("html")).toHaveAttribute("data-palette", name);
      colors.add(
        await p
          .locator(".modal")
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      );
    }
    expect(colors.size).toBe(6);
  }
  await checkPalettes();
  const labels = p.locator(".modal md-switch").first();
  const wasSelected = await labels.evaluate((el) => el.selected);
  await labels.click();
  await expect(labels).toHaveJSProperty("selected", !wasSelected);
  await p.locator(".modal md-outlined-select").first().click();
  await p.locator("md-select-option").filter({ hasText: "Dark" }).click();
  await expect(p.locator("html")).toHaveClass(/dark/);
  await checkPalettes();
  await p.keyboard.press("ArrowRight");
  await expect(p.getByRole("radio", { name: "Green" })).toBeChecked();
  await p.keyboard.press("Escape");
  await p.reload();
  await expect(p.locator("html")).toHaveAttribute("data-palette", "Green");
  await expect(p.locator("html")).toHaveClass(/dark/);
  await expect(p.locator(".count")).toHaveText("50");
  const result = await new AxeBuilder({ page: p })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  console.log(
    result.violations.map((v) => [
      v.id,
      v.nodes[0]?.target,
      v.nodes[0]?.failureSummary,
    ]),
  );
  expect(result.violations.filter((v) => v.impact === "critical")).toEqual([]);
  for (const size of [500, 2000]) {
    count = size;
    await expect(p.locator(".count")).toHaveText(String(size), {
      timeout: 12000,
    });
    await p.getByRole("searchbox").fill("TST101");
    await expect(p.locator(".count")).not.toHaveText(String(size));
    await p.getByRole("searchbox").clear();
  }
  for (const [width, height] of [
    [390, 844],
    [568, 320],
  ]) {
    await p.setViewportSize({ width, height });
    expect(
      await p.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const area = await p.locator(".mapWindow").boundingBox();
    const message = await p.locator(".mapError").boundingBox();
    expect(message.x).toBeGreaterThanOrEqual(area.x);
    expect(message.y).toBeGreaterThanOrEqual(area.y);
    expect(message.x + message.width).toBeLessThanOrEqual(area.x + area.width);
    expect(message.y + message.height).toBeLessThanOrEqual(
      area.y + area.height,
    );
  }
  expect(errors).toEqual([]);
  console.log(
    "Live updates, filters, archive failure, table, saved aircraft, palettes and mobile passed",
  );
} finally {
  await browser.close();
  await server.close();
}
