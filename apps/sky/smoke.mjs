import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4188, strictPort: true },
});
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: process.env.NO_GL
    ? ["--disable-webgl"]
    : [
        "--enable-unsafe-swiftshader",
        "--use-gl=angle",
        "--use-angle=swiftshader",
      ],
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      console.log("Console", m.text().slice(0, 160));
  });
  p.on("requestfailed", (r) =>
    console.log("Failed", r.url().slice(0, 100), r.failure().errorText),
  );
  p.setDefaultTimeout(30000);
  await p.goto(process.env.SKY_URL || "http://127.0.0.1:4188/", {
    waitUntil: "domcontentloaded",
  });
  await p.waitForTimeout(4200);
  await expect(p).toHaveTitle("Sky");
  await expect(p.locator(".brand")).toHaveText("Sky");
  if (!process.env.NO_GL) {
    await expect(p.locator(".map canvas")).toBeVisible();
    await expect(p.locator(".map")).toHaveAttribute("aria-busy", "false", {
      timeout: 30000,
    });
  }
  await p.evaluate(() => document.fonts.ready);
  const fonts = await p.evaluate(() =>
    Array.from(document.fonts)
      .filter((face) => face.status === "loaded")
      .map((face) => face.family),
  );
  expect(fonts).toEqual(
    expect.arrayContaining(["Google Sans", "Google Sans Text"]),
  );
  console.log("Loaded fonts", fonts);
  const snap = async (name) =>
    p.screenshot({
      path: "/tmp/sky-" + (process.env.NO_GL ? "test-" : "") + name + ".png",
    });
  console.log(
    "loaded",
    await p.title(),
    await p.locator(".map").boundingBox(),
    await p.locator("canvas").count(),
  );
  await snap("desktop");
  console.log((await p.locator("body").innerText()).slice(0, 500));
  await p.getByRole("navigation").getByText("History").click();
  if (process.env.SKY_FLIGHT)
    await p.getByRole("searchbox").fill(process.env.SKY_FLIGHT);
  await p
    .locator(".row")
    .filter({ hasText: process.env.SKY_FLIGHT || "" })
    .first()
    .click();
  await p.waitForTimeout(2400);
  await snap("flight");
  const time = p.locator(".timeline md-slider");
  const end = await time.evaluate((el) => el.value);
  await p.getByRole("button", { name: "Play", exact: true }).click();
  await p.waitForTimeout(1250);
  if (await time.evaluate((el) => el.max - el.min > 10)) {
    await expect(time).not.toHaveJSProperty("value", end);
    await p.getByRole("button", { name: "Pause", exact: true }).click();
    const before = await time.evaluate((el) => el.value);
    await time.getByRole("slider").press("ArrowRight");
    await expect(time).toHaveJSProperty("value", before + 1);
  }
  console.log(await p.locator(".timeline").innerText());
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".hide-sheet").waitFor();
  await snap("replay");
  await p.getByRole("navigation").getByText("Live").click();
  await expect(p.locator(".panel")).toBeHidden();
  await p.locator(".show-sheet").waitFor();
  await snap("mobile");
  await p.getByRole("navigation").getByText("Aircraft").click();
  await p.locator(".row").first().click();
  await p.getByText("Sightings", { exact: true }).first().waitFor();
  await p.locator(".row").first().waitFor();
  await p.getByRole("navigation").getByText("Statistics").click();
  await p.getByText("Unique aircraft").waitFor();
  await snap("stats");
  await p.getByRole("button", { name: "Settings", exact: true }).click();
  await p.getByRole("radio", { name: "Teal" }).check();
  await expect(p.locator("html")).toHaveAttribute("data-palette", "Teal");
  await p.locator(".modal md-outlined-select").first().click();
  await p.locator("md-select-option").filter({ hasText: "Dark" }).click();
  await expect(p.locator("html")).toHaveClass(/dark/);
  await snap("settings");
  await p.keyboard.press("Escape");
  await snap("night");
  await p.reload();
  await expect(p.locator("html")).toHaveAttribute("data-palette", "Teal");
  await expect(p.locator("html")).toHaveClass(/dark/);
  expect(errors).toEqual([]);
} finally {
  await b.close();
  await server.close();
}
