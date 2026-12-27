import { expect, test } from "@playwright/test";

import {
  againstAuthored,
  checkClaims,
  checkSnapshots,
  openReader,
  readModel,
  takeSnapshots,
  unbuiltFor,
  undeclaredFor,
} from "path.ux/uxmodel/harness";
import makeModel from "../uxmodel/model.ts";
import rules from "../uxmodel/rules.ts";
import { uxmodelHost } from "path.ux/uxmodel/playwright";

// What a spec says through the harness: open the reader, read the model, hold it to the
// static rules, then take a snapshot in each state and hold those to the conformance rules

const reader = { url: `${uxmodelHost()}/uxmodel/index.html` };

test("the notes app reads, claims nothing that fails, and conforms in each state", async ({
  page,
}) => {
  await openReader(page, reader);
  const output = await readModel(page, reader);
  expect(output.problems).toEqual([]);

  const options = { name: "notes", protocols: [], rules };
  const claims = checkClaims(output, options);
  expect(claims.model.problems).toEqual([]);
  expect(claims.notProved).toEqual([]);
  // init:begin app
  // the app's own rule is in the set, and it holds
  const own = claims.findings.filter((f) => f.rule === "notes.removals-undoable");
  expect(own.map((f) => `${f.subject} ${f.status}`).sort()).toEqual([
    "note.clear() proved",
    "note.delete() proved",
  ]);
  // the control texts reach the rules: each of the rules about text judged something, and none failed
  for (const id of ["notes.distinct-names", "notes.hotkey-text", "notes.tooltip-names-hotkey"]) {
    const found = claims.findings.filter((f) => f.rule === id);
    expect(found.length, id).toBeGreaterThan(0);
    expect(found.filter((f) => f.status === "violated").map((f) => f.subject)).toEqual([]);
  }
  // init:end app

  // reading the model drove the app through its states, so the snapshots start on a fresh page
  await openReader(page, reader);
  const taken = await takeSnapshots(page, output);
  // init:begin app
  expect(taken.map((t) => t.name)).toEqual(["empty", "with notes"]);
  // init:end app

  const runs = checkSnapshots(output, taken, options);
  for (const run of runs) {
    // a run that judged nothing would pass for the wrong reason
    expect(run.findings.length).toBeGreaterThan(0);
    // the app breaks no assumption the model made about its keys, controls, presence or commands
    const broken = run.findings.filter((f) => f.rule.startsWith("conformance."));
    expect(broken.map((f) => `${f.rule} ${f.subject}`)).toEqual([]);
  }
});

test("the app shows what the authored model declares, and the model mentions what the app has", async ({
  page,
}) => {
  await openReader(page, reader);
  const output = await readModel(page, reader);
  const options = { name: "notes", protocols: [], rules };
  const authored = makeModel();

  // the app has nothing the model leaves out, and the model has nothing the app lacks
  expect(undeclaredFor(output, authored, options)).toEqual([]);
  expect(unbuiltFor(output, authored, options)).toEqual([]);

  // and the app shows each command, control and key the model declares, in each state
  const against = againstAuthored(output, authored);
  await openReader(page, reader);
  const taken = await takeSnapshots(page, against);
  for (const run of checkSnapshots(against, taken, options)) {
    const broken = run.findings.filter((f) => f.rule.startsWith("conformance."));
    expect(broken.map((f) => `${f.rule} ${f.subject} ${f.message}`)).toEqual([]);
  }
});
