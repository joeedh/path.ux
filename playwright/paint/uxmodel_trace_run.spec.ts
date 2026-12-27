import fs from "fs";
import path from "path";
import { test } from "@playwright/test";

import {
  DeclaredWrites,
  QuietPressTrace,
  QuietRefusal,
  RestoringRows,
} from "../../scripts/uxmodel/library";
import { rulesText } from "../../scripts/uxmodel/emit";
import { transformText } from "../../scripts/uxmodel/transform";
import { SPEC_TRACE_DIR } from "./spec_traces";
import { paintDesktopRules } from "../../paint/uxmodel/rules";
import { paintTouchMoved, settledText } from "../../paint/uxmodel/rules_touch";
import { type ControlTexts } from "../../scripts/uxmodel/review_rules";
import { runRules } from "./uxmodel_run";
import { holdView, runView, SESSIONS, violatedOnDesktop } from "./uxmodel_trace_view";

// The runs of slice B in Node over the traces and snapshots of earlier runs, each kept as a view.
// They read what earlier runs wrote, so they are skipped unless UXMODEL_TRACE_RUN=1; see
// documentation/uxrecorder.md

test("the first run of slice B, kept as a view", () => {
  test.skip(process.env.UXMODEL_TRACE_RUN !== "1", "reads the traces of an earlier run");
  test.setTimeout(600_000);
  // the rules of step 4.4 and every trace rule of the library, with no rule from the UX review
  runView({
    title : "The first run of slice B",
    view  : "tests/uxadapter/views/paint.trace_findings.txt",
    report: path.join(SPEC_TRACE_DIR, "run-report.txt"),
    review: false,
    rules: (model) =>
      runRules(model, [QuietPressTrace, RestoringRows, DeclaredWrites, QuietRefusal]),
  });
});

/** The text each control showed, which the review's sessions write beside their traces. */
function shownTexts(): ControlTexts {
  return JSON.parse(fs.readFileSync(path.join(SESSIONS, "text.json"), "utf8")) as ControlTexts;
}

test("the run with the rules from the UX review, kept as a view", () => {
  test.skip(process.env.UXMODEL_TRACE_RUN !== "1", "reads the traces of an earlier run");
  test.setTimeout(600_000);
  const text = shownTexts();
  runView({
    title : "The run with the rules from the UX review",
    view  : "tests/uxadapter/views/paint.review_findings.txt",
    report: path.join(SPEC_TRACE_DIR, "review-report.txt"),
    review: true,
    rules : (model) => paintDesktopRules(model, text),
  });
});

test("the desktop rule set moved to touch, kept as two views", () => {
  test.skip(process.env.UXMODEL_TRACE_RUN !== "1", "reads the traces of an earlier run");
  test.setTimeout(600_000);
  const text = shownTexts();
  const again = "Regenerate with UXMODEL_TRACE_RUN=1 UPDATE_VIEWS=1";
  const spec = "playwright/paint/uxmodel_trace_run.spec.ts";
  const { model, lines } = violatedOnDesktop((model) => paintTouchMoved(model, text).rules);
  const { rules, log } = paintTouchMoved(model, text);
  holdView(
    "tests/uxadapter/views/paint.touch-transform.txt",
    [
      "# What became of each desktop rule when the paint app's set was moved to touch, and the set.",
      `# ${again} (${spec})`,
      transformText(log),
      settledText(),
      "",
      rulesText(rules),
      "",
    ].join("\n")
  );
  holdView(
    "tests/uxadapter/views/paint.touch-before.txt",
    [
      "# What the moved rule set, with nothing settled by hand, finds violated on the desktop shell.",
      "# rule | subject | message | the sorts of evidence it occurs in",
      `# ${again} (${spec})`,
      ...lines,
      "",
    ].join("\n")
  );
});
