import { defineConfig } from "@playwright/test";

// The Playwright config of the two checks that need no browser and no server: the static check of
// an authored model, and the check of an exported one. pnpm run uxmodel passes the app through
// UXMODEL_* variables

export default defineConfig({
  testDir : import.meta.dirname,
  projects: [
    { name: "model", testMatch: "model.spec.ts" },
    { name: "check", testMatch: "check.spec.ts" },
  ],
});
