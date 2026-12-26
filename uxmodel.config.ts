import { defineUxModelConfig } from "./buildtools/uxmodel/config.ts";

// This checkout's settings for pnpm run uxmodel, which checks the paint app. A consumer repo writes
// its own at its root

const spec = (name: string) => `playwright/paint/${name}.spec.ts`;

export default defineUxModelConfig({
  name      : "paint",
  artifacts : "paint/artifacts/uxmodel",
  viewsDir  : "tests/uxadapter/views",
  // the views only the trace run holds; a stale one is regenerated with --update --traces
  traceViews: [
    "paint.trace_findings.txt",
    "paint.review_findings.txt",
    "paint.touch-transform.txt",
    "paint.touch-before.txt",
    "paint.touch-trace-run.txt",
    "paint.writes_unseen.txt",
  ],
  build: {
    args      : ["buildtools/esbuild.mjs", "--paint"],
    // the bundles the specs load; a build must leave both newer than its start
    bundles   : ["paint/dist/uxmodel.js", "paint/dist/app.js"],
    sourceDirs: ["paint", "scripts"],
    skipDirs  : ["paint/dist", "paint/artifacts", "node_modules"],
  },
  specs: {
    desktop: [
      "uxmodel_schema",
      "uxmodel_snapshots",
      "uxmodel_canrun_reads",
      "uxmodel_requires",
      "uxmodel_claims",
      "uxmodel_presence",
    ].map(spec),
    touch        : ["uxmodel_touch", "uxmodel_touch_sessions", "uxmodel_two_shells"].map(spec),
    schema       : spec("uxmodel_schema"),
    traceRun     : spec("uxmodel_trace_run"),
    touchTraceRun: spec("uxmodel_touch_trace_run"),
    recordDir    : "playwright/paint",
    specTraces   : "playwright/paint/spec-traces",
  },
  projects  : { desktop: "chromium", touch: "Mobile Chrome" },
  unit: {
    filters     : ["tests/uxmodel", "tests/uxadapter"],
    notification: {
      test      : "tests/paint/notification.test.ts",
      schemaView: "tests/uxadapter/views/paint.schema.txt",
    },
  },
  testDirs  : ["tests/uxmodel", "tests/uxadapter"],
  diffDirs  : ["tests/uxadapter/views", "tests/uxmodel"],
  restore   : ["dist/", "playwright/screenshots/"],
});
