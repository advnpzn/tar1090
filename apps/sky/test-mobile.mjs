import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

const server = await preview({
  preview: { host: "127.0.0.1", port: 4190, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader",
  ],
});
const sizes = [
  [320, 568],
  [360, 640],
  [375, 667],
  [390, 844],
  [430, 932],
  [568, 320],
  [667, 375],
  [844, 390],
  [932, 430],
];

try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const flight = {
    id: 1,
    hex: "800001",
    flight: "SKY123",
    first: 100,
    last: 200,
    positions: 2,
  };
  // Keep the real map controls and player, with no external tiles or receiver dependency.
  await page.route("**/*", (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    const respond = (json) => route.fulfill({ json });
    if (pathname.startsWith("/styles/"))
      return respond({
        version: 8,
        sources: {},
        layers: [],
        glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      });
    if (hostname !== "127.0.0.1") return route.abort();
    if (pathname === "/sky-config.json")
      return respond({ photos: false, routes: false });
    if (pathname === "/data/receiver.json") return respond({ refresh: 1000 });
    if (pathname === "/data/aircraft.json")
      return respond({ now: Date.now() / 1000, aircraft: [] });
    if (pathname === "/api/v1/health") return respond({ state: "recording" });
    if (pathname === "/api/v1/flights/1") return respond(flight);
    if (pathname === "/api/v1/flights/1/track")
      return respond({
        items: [
          { ts: 100, lat: 12, lon: 78 },
          { ts: 200, lat: 12.1, lon: 78.1 },
        ],
        more: false,
      });
    if (pathname === "/api/v1/flights")
      return respond({ items: [flight], more: false });
    return route.continue();
  });
  await page.goto("http://127.0.0.1:4190/?session=1&at=100");
  await page.locator(".tools").waitFor();
  await page.locator(".timeline").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  const workspace = page.locator(".workspace");
  const panel = page.locator(".panel");
  const timeline = page.locator(".timeline");
  async function settle() {
    await workspace.evaluate(async (node) => {
      // Rotation changes the measured player height after the first layout.
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      await Promise.all(
        node
          .getAnimations({ subtree: true })
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished.catch(() => {})),
      );
    });
  }

  async function checkClosed() {
    await expect(workspace).toHaveAttribute("data-sheet", "hidden");
    await expect(panel).toBeHidden();
    await expect(timeline).toBeHidden();
    await expect(page.locator(".show-sheet")).toBeVisible();
    expect(await page.locator(".mapWindow").boundingBox()).toEqual(
      await workspace.boundingBox(),
    );
  }

  async function checkLayout(width, height) {
    await page.setViewportSize({ width, height });
    await settle();
    // A visible button may still be covered by a different overlay.
    const blocked = await page.evaluate(() => {
      const problems = [];
      for (const node of document.querySelectorAll(
        "header button, .tools button, .timeline button, .timeline select, .timeline md-slider, .grip, .hide-sheet, .show-sheet, .collapseBtn",
      )) {
        const r = node.getBoundingClientRect();
        if (!r.width || getComputedStyle(node).visibility === "hidden")
          continue;
        const hit = document.elementFromPoint(
          r.x + r.width / 2,
          r.y + r.height / 2,
        );
        if (
          !node.contains(hit) ||
          r.left < -1 ||
          r.right > innerWidth + 1 ||
          r.top < -1 ||
          r.bottom > innerHeight + 1
        )
          problems.push({
            control: node.ariaLabel || node.innerText.trim(),
            hit: hit?.className,
            x: r.x,
            y: r.y,
          });
      }
      for (const node of document.querySelectorAll(
        "body, .scroll, .timeline, nav",
      ))
        if (node.scrollWidth > node.clientWidth + 1)
          problems.push(node.className + " overflow");
      const count = document.querySelector(".playback-actions small");
      if (count && count.clientHeight > 32)
        problems.push("Aircraft count wraps");
      return problems;
    });
    expect(blocked, `Controls at ${width}x${height}`).toEqual([]);
  }
  for (const [width, height] of sizes) {
    await checkLayout(width, height);
    if (width < height) {
      await tap("Expand panel");
      await expect(page.locator(".tools")).toBeHidden();
      await checkLayout(width, height);
      await tap("Show map");
      await checkClosed();
      await checkLayout(width, height);
      await tap("Show panel");
      await expect(timeline).toBeVisible();
      await expect(workspace).toHaveAttribute("data-sheet", "peek");
    } else {
      await tap("Toggle side panel");
      await expect(page.locator(".panel")).toHaveCount(0);
      await checkLayout(width, height);
      await tap("Toggle side panel");
    }
    await expect(page.locator(".tools")).toBeVisible();
  }
  await checkLayout(320, 568);
  await tap("Play");
  await tap("Pause");
  const slider = timeline.locator("md-slider");
  const time = await slider.evaluate((node) => node.value);
  await tap("Hide panel");
  await checkClosed();
  await tap("Show panel");
  await expect(slider).toHaveJSProperty("value", time);
  await settle();
  await tap("Map layers");
  await expect(page.getByText("Map style")).toBeVisible();
  await tap("Map layers");
  await tap("Return live");
  await expect(page.locator(".timeline")).toHaveCount(0);
  await checkClosed();
  await expect(page.locator(".show-sheet")).toContainText("Live aircraft");
  const client = await page.context().newCDPSession(page);
  async function drag(selector, dy) {
    const rect = await page.locator(selector).boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const top = () =>
      panel.evaluate((node) => node.getBoundingClientRect().top);
    const before = await top();
    const touch = (type, delta) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: y + delta }],
      });
    await touch("touchStart", 0);
    await touch("touchMove", dy);
    await expect(workspace).toHaveAttribute("data-dragging", "");
    expect((await top()) - before).toBeCloseTo(dy, 0);
    await touch("touchEnd", dy);
    await settle();
  }
  await drag(".show-sheet", -80);
  await expect(workspace).toHaveAttribute("data-sheet", "peek");
  await drag(".grip", 80);
  await checkClosed();
  await drag(".show-sheet", -80);
  await tap("Hide panel");
  await checkClosed();
  await tap("Show panel");
  await expect(workspace).toHaveAttribute("data-sheet", "full");
  await expect(panel).toHaveCSS("transition-duration", /0\.32s/);
  await settle();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap("Show map");
  await checkClosed();
  await expect(panel).toHaveCSS("transition-duration", "0s");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const size of sizes) await checkLayout(...size);
  expect(errors).toEqual([]);
  console.log(
    "Live and replay controls passed at",
    sizes.length,
    "phone sizes",
  );
} finally {
  await browser.close();
  await server.close();
}
