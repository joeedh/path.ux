import { defineUxModelConfig } from "path.ux/uxmodel/config";

// The notes fixture's settings for the UX model runner, laid out as a consumer repo's would be:
// its own root, its own specs and its own Playwright config. Run it with pnpm run uxmodel:fixture

export default defineUxModelConfig({
  name      : "notes",
  rules     : "uxmodel/rules.ts",
  model     : "uxmodel/model.ts",
  reader    : { page: "uxmodel/index.html" },
  artifacts : "artifacts/uxmodel",
  viewsDir  : "views",
  traceViews: [],
  build: {
    args      : ["build.mjs"],
    bundles   : ["dist/app.js", "dist/uxmodel.js"],
    // the app's own sources, and the path.ux checkout its bundles are built from
    sourceDirs: [".", "../scripts"],
    skipDirs  : ["dist", "artifacts", "node_modules", "specs"],
  },
  specs: {
    desktop: ["specs/smoke.spec.ts", "specs/harness.spec.ts"],
    schema : "specs/smoke.spec.ts",
    testDir: "specs",
  },
  projects  : { desktop: "chromium" },
  unit      : { filters: [] },
  testDirs  : [],
  diffDirs  : ["views"],
  restore   : [],
});
