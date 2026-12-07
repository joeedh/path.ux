import fs from "fs";
import { type Page } from "@playwright/test";

import { schemaFromJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { expect, nextFrames, screenPasses, test } from "./app";
import { pointAtCanvas, splitCanvas } from "./uxmodel_canvases";
import { openReader, STATES, takeStep, type ReaderWindow, type Step } from "./uxmodel_states";

// Each command's declared writes in the paint app's model, held against the terms it changes when
// it runs in each driven state where it can run. A declared term no run changed is listed in a
// committed view that UPDATE_VIEWS=1 rewrites. Run `pnpm run build` first

const VIEW = "tests/uxadapter/views/paint.writes_unseen.txt";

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

/** States of the spec's own past the driven ones, each entered from a fresh page. */
const OWN_STATES: { name: string; enter(page: Page): Promise<void> }[] = [
  {
    name: "two canvases, the second in use, after an update pass",
    async enter(page) {
      await splitCanvas(page);
      await pointAtCanvas(page, 1);
      await page.keyboard.press("=");
      await screenPasses(page);
    },
  },
];

const WRONG_CANVAS =
  'true of the app: an update pass leaves ctx.canvas on the last canvas in screen order, which a view command acts on; pinned by "FAULT: after an update pass a View menu command acts on the last canvas in screen order" (faults_pinned.spec.ts)';

/** The changes to a canvas other than the one in use that are true of the app, by state and command. */
const OTHER_CANVAS: Record<string, string> = Object.fromEntries(
  ["view.zoom(dir=1)", "view.zoom(dir=-1)", "view.fit()", "view.actual_size()"].map((id) => [
    `${OWN_STATES[0].name}: ${id}`,
    WRONG_CANVAS,
  ])
);

const STATE_NAMES = [...STATES.map((state) => state.name), ...OWN_STATES.map((own) => own.name)];

type WritesWindow = ReaderWindow & {
  appFingerprint(schema: SchemaJSON): string;
  inUseNow(schema: SchemaJSON): string | undefined;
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

/**
 * The model paths of the terms whose value differs. A term of the canvas the command ran in is
 * read as `canvases[n]`, and one of any other canvas as `canvases[n]` with `@other`.
 */
function changedPaths(
  before: Map<string, string>,
  after: Map<string, string>,
  ranIn: string | undefined
): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  const changed = [...keys].filter((key) => before.get(key) !== after.get(key));
  const named = changed.map((key) => {
    const member = /^canvases\[(\d+)\]\.(.*)$/.exec(key);
    if (member === null) {
      return key;
    }
    return `canvases[n].${member[2]}${member[1] === ranIn ? "" : "@other"}`;
  });
  return [...new Set(named)];
}

/** The canvas a command run from code runs in: the one in use, or the only one. */
async function ranIn(page: Page, schema: SchemaJSON, terms: Map<string, string>) {
  const inUse = await page.evaluate((s) => (window as unknown as WritesWindow).inUseNow(s), schema);
  if (inUse !== undefined) {
    return inUse.slice(inUse.indexOf("#") + 1);
  }
  const ids = new Set(
    [...terms.keys()].flatMap((key) => /^canvases\[(\d+)\]\./.exec(key)?.[1] ?? [])
  );
  return ids.size === 1 ? [...ids][0] : undefined;
}

/**
 * Takes a driven state's steps from the last fresh page before it, on a page loaded afresh, or
 * enters one of the spec's own states. Waits for the screen's update passes, which draw what a
 * step changed: a loaded file's view is fitted only when a pass reaches the canvas.
 */
async function enter(page: Page, index: number) {
  if (index >= STATES.length) {
    await openReader(page);
    await page.evaluate(() => {
      const w = window as unknown as WritesWindow;
      w.useMemoryClipboard();
      w.toolActivity.start();
    });
    await OWN_STATES[index - STATES.length].enter(page);
    await page.evaluate(() => (window as unknown as WritesWindow).toolActivity.whenSettled(5000));
    await screenPasses(page);
    return;
  }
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
  await screenPasses(page);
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
  for (let i = 0; i < STATE_NAMES.length; i++) {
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
      const canvas = await ranIn(page, schema, before);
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
        failed.push(`${STATE_NAMES[state]}: ${command} threw ${error}`);
      }
      await nextFrames(page);
      await screenPasses(page);
      const after = await termsNow(page, schema);
      const seen = changed.get(command) ?? new Map<string, string[]>();
      seen.set(STATE_NAMES[state], changedPaths(before, after, canvas));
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
  // a declared `canvases[n]` term covers the canvas the command ran in, and no other
  const otherCanvas: string[] = [];
  for (const [command, byState] of changed) {
    const writes = declared.get(command);
    for (const [state, paths] of writes === undefined ? [] : byState) {
      const stray = paths.filter((path) => !writes!.has(path));
      if (stray.length === 0) {
        continue;
      }
      if (`${state}: ${command}` in OTHER_CANVAS) {
        otherCanvas.push(`${state}: ${command}`);
      } else {
        undeclared.push(`${state}: ${command} changed ${stray.join(", ")}`);
      }
    }
  }
  expect(undeclared).toEqual([]);
  expect(otherCanvas.sort()).toEqual(Object.keys(OTHER_CANVAS).sort());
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
  const lines = [
    "# Each declared write that no run of the command changed, in the states",
    "# uxmodel_writes.spec.ts drives. A doubt about the declaration, not a fault.",
    "# Regenerate with UPDATE_VIEWS=1 (playwright/paint/uxmodel_writes.spec.ts)",
    "",
  ];
  for (const [command, writes] of [...declared].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const seen = new Set([...(changed.get(command)?.values() ?? [])].flat());
    const never = [...writes].filter((path) => !seen.has(path)).sort();
    if (changed.has(command) && never.length > 0) {
      lines.push(`${command}: ${never.join(", ")}`);
    }
  }
  const text = lines.join("\n") + "\n";
  if (process.env.UPDATE_VIEWS) {
    fs.writeFileSync(VIEW, text);
  }
  expect(text, `${VIEW} is stale; rerun with UPDATE_VIEWS=1`).toBe(
    fs.readFileSync(VIEW, "utf8").replace(/\r\n/g, "\n")
  );
});
