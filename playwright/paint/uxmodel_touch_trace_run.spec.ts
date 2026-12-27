import fs from "fs";
import path from "path";
import { expect, test } from "@playwright/test";

import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { PHONE_TRACE_DIR } from "./spec_traces";
import { type ControlTexts } from "../../scripts/uxmodel/review_rules";
import { paintTouchRules, waiveTouch } from "../../paint/uxmodel/rules_touch";
import { readSchema } from "./uxmodel_run";
import { runView, specSources } from "./uxmodel_trace_view";

// The touch rules in Node over the traces of the phone specs, the touch counterpart of
// uxmodel_trace_run.spec.ts. It reads what a recorded run on Mobile Chrome wrote, so it is skipped
// unless UXMODEL_TRACE_RUN=1

const read = <T>(file: string): T =>
  JSON.parse(fs.readFileSync(path.join(PHONE_TRACE_DIR, file), "utf8")) as T;

test("the touch rules over the recorded phone specs, kept as a view", () => {
  test.skip(process.env.UXMODEL_TRACE_RUN !== "1", "reads the traces of an earlier run");
  test.setTimeout(600_000);
  const text = read<ControlTexts>("text.json");
  runView({
    title   : "The recorded phone specs",
    view    : "tests/uxadapter/views/paint.touch-trace-run.txt",
    report  : path.join(PHONE_TRACE_DIR, "run-report.txt"),
    spec    : "playwright/paint/uxmodel_touch_trace_run.spec.ts, UXMODEL_TRACE_RUN=1",
    evidence: () => {
      const schemaRead = readSchema(read<SchemaJSON>("schema.json"));
      waiveTouch(schemaRead.model);
      const sources = specSources(PHONE_TRACE_DIR);
      expect(sources.length).toBeGreaterThan(0);
      return { schemaRead, sources };
    },
    rules   : (model) => paintTouchRules(model, text),
  });
});
