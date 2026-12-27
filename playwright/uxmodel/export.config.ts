import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

import { uxmodelWebServer } from "../../buildtools/uxmodel/playwright.ts";

// The config of `uxmodel export`: it serves the app's root, as the app's own config does, and runs
// the one spec that reads the app's model. pnpm run uxmodel passes the app through UXMODEL_*
// variables and the port through PLAYWRIGHT_PORT

const serve = fileURLToPath(new URL("../../buildtools/uxmodel/serve.ts", import.meta.url));

export default defineConfig({
  testDir  : import.meta.dirname,
  testMatch: "export.spec.ts",
  projects : [{ name: "export", use: { browserName: "chromium" } }],
  webServer: uxmodelWebServer(process.env.UXMODEL_ROOT ?? process.cwd(), serve),
});
