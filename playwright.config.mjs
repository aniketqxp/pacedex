import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined);
export default defineConfig({
  testDir: "./tests-browser", testMatch: "**/*.pw.mjs", workers: 1,
  use: { baseURL: "http://127.0.0.1:8791", browserName: "chromium", launchOptions: { executablePath }, serviceWorkers: "block" },
  webServer: { command: "node scripts/local-server.mjs", url: "http://127.0.0.1:8791", reuseExistingServer: true },
});
