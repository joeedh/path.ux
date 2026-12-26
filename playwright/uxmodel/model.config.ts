import { defineConfig } from "@playwright/test";

// The static model check's Playwright config. It has no browser and no server: the check runs in
// Node on the authored model alone. pnpm run uxmodel passes the app through UXMODEL_* variables

export default defineConfig({
  testDir  : import.meta.dirname,
  testMatch: "model.spec.ts",
  projects : [{ name: "model" }],
});
