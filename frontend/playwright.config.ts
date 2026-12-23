import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const systemChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath = process.env.PLAYWRIGHT_CHROME || (existsSync(systemChrome) ? systemChrome : undefined);

export default defineConfig({
  testDir: "./tests",
  timeout: 300_000,
  expect: { timeout: 45_000 },
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_TEST_URL || "http://127.0.0.1:3000",
    launchOptions: { executablePath },
    trace: "retain-on-failure",
  },
  reporter: "list",
});
