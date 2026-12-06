import { expect, test, type Page } from "@playwright/test";

import { schemaFromJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { nextFrames } from "./app";
import { openReader, STATES, takeStep, type ReaderWindow, type Step } from "./uxmodel_states";

// Each command's declared writes in the paint app's model, held against the terms it changes when
// it runs in each driven state where it can run. Run `pnpm run build` first

/** The commands the spec does not run, with why. Their writes are held by the recorded sessions. */
const NOT_RUN: Record<string, string> = {
  "app.open()"        : "opens a file chooser, which a page driven from code cannot answer",
  "app.save()"        : "writes a file through the platform's save dialog",
  "app.save_as()"     : "writes a file through the platform's save dialog",
  "paint.export_png()": "writes a file through the platform's save dialog",
  "paint.stroke"      : "a gesture's command, run by the canvas's machine from a pointer press",
  "shape.add"         : "a gesture's command, run by the canvas's machine from a pointer release",
  "shape.select"      : "a gesture's command, run by the canvas's machine from a pointer release",
  "shape.translate"   : "a gesture's command, run by the canvas's machine from a pointer release",
};

/** The commands that declare no writes, with why none can be stated. */
const NO_WRITES: Record<string, string> = {
  "app.undo()": "changes what the step it undoes changed, which the model cannot name by step",
  "app.redo()": "changes what the step it redoes changed, which the model cannot name by step",
  "app.new()":
    "replaces the document and resets every canvas's view, and a write names only the input's own instance",
  "app.open()":
    "replaces the document and resets every canvas's view, and a write names only the input's own instance",
};

type WritesWindow = ReaderWindow & {
  appFingerprint(schema: SchemaJSON): string;
  toolActivity: { start(): void; whenSettled(timeout?: number): Promise<boolean> };
  C: { api: { execTool(ctx: unknown, path: string): Promise<unknown> } };
};

/** Each term's value, an instance's under its model path (`canvases[n].zoom`) and its index. */
async function termsNow(page: Page, schema: SchemaJSON): Promise<Map<string, string>> {
  const text = await page.evaluate(
    (s) => (window as unknown as WritesWindow).appFingerprint(s),
    schema
  );
  const { terms } = JSON.parse(text) as { terms: Record<string, unknown> };
  return new Map(Object.entries(terms).map(([path, value]) => [path, JSON.stringify(value)]));
}

/** The model paths of the terms whose value differs, with an instance's index read as `[n]`. */
function changedPaths(before: Map<string, string>, after: Map<string, string>): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  const changed = [...keys].filter((key) => before.get(key) !== after.get(key));
  return [...new Set(changed.map((key) => key.replace(/^canvases\[\d+\]\./, "canvases[n].")))];
}

/** Takes a driven state's steps from the last fresh page before it, on a page loaded afresh. */
async function enter(page: Page, index: number) {
  let from = 0;
  for (let i = 0; i <= index; i++) {
    if (STATES[i].steps.some(([step]) => step === "fresh page")) {
      from = i;
    }
  }
  await openReader(page);
  await page.evaluate(() => {
    const w = window as unknown as WritesWindow;
    w.useMemoryClipboard();
    w.toolActivity.start();
  });
  for (const state of STATES.slice(from, index + 1)) {
    for (const [step, arg] of state.steps) {
      if (step !== "fresh page") {
        await takeStep(page, step as Step, arg);
      }
    }
  }
  await page.evaluate(() => (window as unknown as WritesWindow).toolActivity.whenSettled(5000));
  await nextFrames(page);
}

test("each command changes only what it declares it writes, in every driven state", async ({
  browser,
}) => {
  test.setTimeout(900_000);
  const first = await browser.newPage();
  await openReader(first);
  const output = await first.evaluate(() => (window as unknown as WritesWindow).readPaintModel());
  const schema = output.schema as SchemaJSON;
  const { model } = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
  const commands = [...model.commands.values()];
  const gated = commands.filter((c) => c.requires !== undefined || c.opaque).map((c) => c.id);

  // each driven state, and each command that may run there
  const runs: { state: number; command: string }[] = [];
  for (let i = 0; i < STATES.length; i++) {
    await enter(first, i);
    const answers = await first.evaluate(
      (ids) => (window as unknown as WritesWindow).refusals(ids),
      gated
    );
    for (const command of commands) {
      if (command.id in NOT_RUN) {
        continue;
      }
      if (!gated.includes(command.id) || answers[command.id].reason === "") {
        runs.push({ state: i, command: command.id });
      }
    }
  }
  await first.close();

  // each run on a page that has just entered its state; four pages share the runs
  const changed = new Map<string, Map<string, string[]>>();
  const failed: string[] = [];
  let next = 0;
  const worker = async () => {
    const page = await browser.newPage();
    for (let at = next++; at < runs.length; at = next++) {
      const { state, command } = runs[at];
      await enter(page, state);
      const before = await termsNow(page, schema);
      const error = await page.evaluate(async (id) => {
        const w = window as unknown as WritesWindow;
        try {
          await w.C.api.execTool(w.C, id);
        } catch (e) {
          return String(e);
        }
        await w.toolActivity.whenSettled(5000);
        return "";
      }, command);
      if (error !== "") {
        failed.push(`${STATES[state].name}: ${command} threw ${error}`);
      }
      await nextFrames(page);
      const after = await termsNow(page, schema);
      const seen = changed.get(command) ?? new Map<string, string[]>();
      seen.set(STATES[state].name, changedPaths(before, after));
      changed.set(command, seen);
    }
    await page.close();
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  expect(failed).toEqual([]);

  // a change the command does not declare fails; a declared term no run changed is a doubt
  const undeclared: string[] = [];
  const declared = new Map<string, Set<string>>();
  for (const command of commands) {
    if (command.writes !== undefined) {
      declared.set(command.id, new Set(command.writes.map((term) => term.path)));
    }
  }
  for (const [command, byState] of changed) {
    const writes = declared.get(command);
    for (const [state, paths] of writes === undefined ? [] : byState) {
      const stray = paths.filter((path) => !writes!.has(path));
      if (stray.length > 0) {
        undeclared.push(`${state}: ${command} changed ${stray.join(", ")}`);
      }
    }
  }
  expect(undeclared).toEqual([]);
  expect(
    commands
      .filter((c) => c.writes === undefined)
      .map((c) => c.id)
      .sort()
  ).toEqual(Object.keys(NO_WRITES).sort());
  expect(
    commands
      .filter((c) => !changed.has(c.id))
      .map((c) => c.id)
      .sort()
  ).toEqual(Object.keys(NOT_RUN).sort());
  const unseen = [...declared].flatMap(([command, writes]) => {
    const seen = new Set([...(changed.get(command)?.values() ?? [])].flat());
    const never = [...writes].filter((path) => !seen.has(path));
    return changed.has(command) && never.length > 0 ? [`${command}: ${never.join(", ")}`] : [];
  });
  console.log(JSON.stringify({ runs: runs.length, declaredButUnchanged: unseen }, null, 1));
});
