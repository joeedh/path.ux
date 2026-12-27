import { defineConfig, devices } from "@playwright/test";

import { uxmodelWebServer } from "path.ux/uxmodel/playwright";

// What a consumer's Playwright config holds: its specs, a project, and the runner's static server
// for the app's own root, which is where the runner starts Playwright. pnpm run uxmodel passes the
// reporter and the port. It avoids import.meta, since an app whose package is not a module loads
// this file as CommonJS, and it names the server script itself for the same reason

export default defineConfig({
  testDir  : "./specs",
  projects : [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: uxmodelWebServer(process.cwd(), "../buildtools/uxmodel/serve.ts"),
});
