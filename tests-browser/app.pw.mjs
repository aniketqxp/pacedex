import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const unlock = async (page) => { await page.goto("/#key=local-demo"); await expect(page.locator(".meter")).toHaveCount(3); };
test("screenshots of actual app desktop and mobile", async ({ page }) => {
  await mkdir("docs/screenshots", { recursive: true });
  for (const [name, width, height] of [["desktop", 1280, 850], ["mobile", 390, 844]]) {
    await page.setViewportSize({ width, height }); await unlock(page);
    await page.emulateMedia({ reducedMotion: "reduce" }); await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("three provider rings, model groups, visibility and keyboard reset", async ({ page }) => {
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await unlock(page);
  await expect(page.locator(".meter .pct")).toHaveCount(3);
  await expect(page.locator(".groups li")).toHaveCount(2);
  await expect(page.locator(".groups li").nth(1)).toContainText("5h —");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.locator('[data-provider="antigravity"] .status')).toContainText("Reporting");
  await expect(page.locator("#sheet")).not.toContainText("Sign in with");
  await page.keyboard.press("Escape");
  await expect(page.locator(".pct").first()).toContainText("62");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator('[data-visible="antigravity"]').uncheck();
  await expect(page.locator(".meter")).toHaveCount(2);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.reload(); await expect(page.locator(".meter")).toHaveCount(2);
  await expect(page.locator(".pct").first()).toContainText("62");
  await page.locator(".ring").first().focus(); await page.keyboard.press("Enter");
  await expect(page.locator(".meter").first()).toHaveClass(/flip/);
  expect(errors).toEqual([]);
});
test("history opt-in, retention, export and delete work through the actual Worker", async ({ page }) => {
  await unlock(page); await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator("#historyStatus")).toContainText("Collection off");
  await page.locator("#historyEnabled").check(); await page.locator("#historyRetention").selectOption("1");
  await page.getByRole("button", { name: "Save history preferences" }).click();
  await expect(page.locator("#historyStatus")).toContainText("Collection on");
  const downloadPromise = page.waitForEvent("download"); await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise; expect(download.suggestedFilename()).toBe("pacedex-history.json");
  const stream = await download.createReadStream(); let content = ""; for await (const chunk of stream) content += chunk;
  const exported = JSON.parse(content); expect(exported.schemaVersion).toBe(1); expect(exported.retentionMonths).toBe(1);
  expect(content).not.toMatch(/access_token|refresh_token|local-demo|local-widget|account_id/);
  // Clearing a successful deletion must not depend on another read succeeding.
  await page.route("**/api/history", (route) => route.request().method() === "GET" ? route.abort() : route.continue());
  page.once("dialog", (dialog) => dialog.accept()); await page.getByRole("button", { name: "Delete all history" }).click();
  await expect(page.locator("#historyStatus")).toContainText("Collection off");
  await expect(page.locator("#historySummary")).toContainText("No observations");
  expect(await page.evaluate(() => localStorage.getItem("history"))).toBeNull();
});
test("real provider states and independent reset windows render without fabricated percentages", async ({ page }) => {
  let state;
  await page.route("**/api/usage", (route) => route.fulfill({ json: state }));
  let scenario = 0;
  for (const [entry, text] of [
    [{ linked: false }, "Set up Claude Code"],
    [{ linked: true }, "Waiting for first update"],
    [{ linked: true, fetched_at: Date.now() - 7200000, weekly: { used_percent: 40 } }, "Not updated"],
    [{ linked: true, fetched_at: Date.now(), error: "synthetic failure" }, "Update failed"],
    [{ linked: true, fetched_at: Date.now(), weekly: { used_percent: 90, resets_at: new Date(Date.now() - 1000).toISOString() }, session: { used_percent: 0, resets_at: new Date(Date.now() + 3600000).toISOString() } }, "Reset pending"],
  ]) {
    state = { claude: entry, codex: { linked: false } }; await page.goto(`/?scenario=${scenario++}#key=local-demo`);
    await expect(page.locator(".meter").first()).toContainText(text);
    if (text === "Reset pending") { await expect(page.locator(".meter").first().locator(".pct")).toHaveCount(0); await expect(page.locator(".session").first()).toContainText("0%"); }
  }
});
test("key changes discard pending usage and history responses", async ({ page }) => {
  await unlock(page);
  let release; const gate = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/usage", async (route) => { await gate; await route.fulfill({ json: { claude: { linked: true, fetched_at: Date.now(), weekly: { used_percent: 99 } } } }); });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Forget access key on this phone" }).click();
  release(); await page.waitForTimeout(100);
  expect(await page.evaluate(() => localStorage.getItem("snapshot"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("key"))).toBeNull();
});
