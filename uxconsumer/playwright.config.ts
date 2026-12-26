import { defineConfig, devices } from "@playwright/test";

import { uxmodelWebServer } from "../buildtools/uxmodel/playwright.ts";

// What a consumer's Playwright config holds: its specs, a project, and the runner's static server
// for the app's own root. pnpm run uxmodel passes the reporter and the port

export default defineConfig({
  testDir  : "./specs",
  projects : [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: uxmodelWebServer(import.meta.dirname),
});
