import fs from "fs";
import path from "path";
import { type Page } from "@playwright/test";

import { type MeasuredControl } from "../../paint/uxmodel/touch_measure";
import { measuredSizes } from "../../scripts/uxadapter/sizes";
import { check } from "../../scripts/uxmodel/check";
import { schemaText } from "../../scripts/uxmodel/emit";
import { snapshotFromJSON } from "../../scripts/uxmodel/json";
import { type Model } from "../../scripts/uxmodel/model";
import { expect, screenPasses, test } from "./app";
import { MOBILE_PROJECT } from "./spec_traces";
import { paintTouchRules, waiveTouch } from "../../paint/uxmodel/rules_touch";
import { type TouchSide } from "../../paint/uxmodel/rules_touch_custom";
import { readSchema, sizesText, type Taken } from "./uxmodel_run";
import {
  findingsByStatus,
  openPhoneReader,
  phoneOnly,
  view,
  type StateFindings,
  type TouchWindow,
} from "./uxmodel_touch_view";

// The touch shell read into the model on a phone, and the touch rule set run on what it shows in
// each phone state. Run `pnpm run build` first. The phone's own size is read for every rule, and
// a narrower one for the rules about sizes, spacing and clipped text (O10)

const VIEWS = "tests/uxadapter/views";
const OUT = process.env.UXMODEL_TOUCH ?? "paint/artifacts/uxmodel/touch";
const SPEC = "uxmodel_touch.spec.ts";
const NARROW = { width: 360, height: 640 };
/** The rules run at the narrow size. */
const SIZE_RULES = ["paint.target-size", "touch.target-spacing", "touch.names-not-clipped"];

/**
 * What the adapter is expected to report. Only another tool runs the library's New and Open, and
 * only the question before Open shows the button of the last, which no term tells from the
 * question before New. No sort covers either case (F23, N15).
 */
const ISSUES = ["app.new", "app.open", "paint.discard_and_open"].map(
  (tool) => `the tool ${tool} is registered, no route names it, and no sort says why`
);

/** Reads the model on one page load, and a snapshot of each phone state on the next. */
async function readPhone(page: Page) {
  await openPhoneReader(page);
  const output = await page.evaluate(() => (window as unknown as TouchWindow).readPaintModel());
  await openPhoneReader(page);
  const names = await page.evaluate(() => (window as unknown as TouchWindow).phoneStateNames());
  const closings = await page.evaluate(() => (window as unknown as TouchWindow).phoneClosings);
  const taken: Taken[] = [];
  let boxes: Record<string, number> = {};
  for (const [i, name] of names.entries()) {
    await page.evaluate((i) => (window as unknown as TouchWindow).enterPhoneState(i), i);
    await screenPasses(page, 3);
    const read = await page.evaluate(
      (s) => (window as unknown as TouchWindow).readSnapshot(s),
      output.schema
    );
    taken.push({ name, read });
    if (i === 0) {
      boxes = await boxSides(page);
    }
  }
  return { output, taken, closings, boxes };
}

/** The shorter side of five controls of the first state, as Playwright's `boundingBox` has them. */
async function boxSides(page: Page): Promise<Record<string, number>> {
  const found: Record<string, string> = {
    "paint_phone_main_bar/cmd:app.undo()"                   : '[data-tile="Undo"]',
    "paint_phone_main_bar/cmd:app.redo()"                   : '[data-tile="Redo"]',
    "paint_phone_context_row/prop:tools.brushes[n].radius":
      '[data-context-row] [datapath$=".radius"]',
    "paint_phone_context_row/prop:tools.brushes[n].strength":
      '[data-context-row] [datapath$=".strength"]',
    "paint_phone_context_row/prop:tools.brushes[n].color":
      '[data-context-row] [datapath$=".color"]',
  };
  const out: Record<string, number> = {};
  for (const [id, selector] of Object.entries(found)) {
    const box = (await page.locator(selector).first().boundingBox())!;
    out[id] = Math.round(Math.min(box.width, box.height) * 100) / 100;
  }
  return out;
}

/** What the touch rules measured in one state. */
function sideOf(read: Taken["read"], chrome: TouchSide["chrome"], closings: TouchSide["closings"]) {
  const extras = read.extras as {
    touch: MeasuredControl[];
    scrolled: MeasuredControl[][];
    shapeTargets: TouchSide["shapes"];
  };
  const { touch, scrolled, shapeTargets } = extras;
  return { controls: touch, scrolled, shapes: shapeTargets, chrome, closings };
}

/** Runs the touch rule set on every state, each snapshot read back from JSON. */
function runTouch(
  { output, taken, closings }: Awaited<ReturnType<typeof readPhone>>,
  keep: (rule: string) => boolean = () => true
): { model: Model; runs: StateFindings[]; sized: ReturnType<typeof measuredSizes> } {
  const sized = measuredSizes(
    output.schema,
    taken.map((t) => ({ state: t.name, sizes: t.read.sizes }))
  );
  const schemaRead = readSchema(sized.schema);
  const { model } = schemaRead;
  waiveTouch(model);
  const runs = taken.map(({ name, read }) => {
    const rules = paintTouchRules(
      model,
      output.side.text,
      sideOf(read, output.side.chrome, closings)
    );
    const snapshot = snapshotFromJSON(read.snapshot, schemaRead);
    const findings = check(model, rules, { snapshot }).filter((f) => keep(f.rule));
    return { name, findings };
  });
  return { model, runs, sized };
}

/** How many controls with each role a scope shows, by state, for the limit on a bar's buttons. */
function buttonCounts(model: Model, taken: readonly Taken[]): string[] {
  const roles = ["tool-button", "menu-opener"];
  return [...model.scopes.keys()].sort().flatMap((scope) => {
    const counts = taken.map(({ read }) => {
      const here = new Set(
        read.snapshot.nodes
          .filter((n) => n.present && n.id.scope === scope)
          .map((n) => `${n.id.scope}/${n.id.kind}:${n.id.subject}`)
      );
      return roles.map(
        (role) =>
          [...model.nodes].filter(([id, node]) => here.has(id) && node.roles.includes(role)).length
      );
    });
    const most = roles.map((_, i) => Math.max(0, ...counts.map((c) => c[i])));
    return most.some((n) => n > 0)
      ? [`${scope} | ${roles.map((role, i) => `${role} ${most[i]}`).join(", ")}`]
      : [];
  });
}

test("the touch shell's model, its sizes and the touch rules on them", async ({ page }) => {
  phoneOnly(MOBILE_PROJECT);
  test.setTimeout(300_000);

  const phone = await readPhone(page);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "read.json"), JSON.stringify(phone, null, 1));
  await page.setViewportSize(NARROW);
  const narrow = await readPhone(page);

  const wide = runTouch(phone);
  const small = runTouch(narrow, (rule) => SIZE_RULES.includes(rule));
  const issues = phone.output.side.issues;

  // the adapter and the browser agree on a control's size here too
  expect(Object.keys(phone.boxes).length).toBe(5);
  for (const [id, side] of Object.entries(phone.boxes)) {
    expect(phone.taken[0].read.sizes[id], id).toBeCloseTo(side, 1);
  }

  // a reader that took every control for scrolled away would leave the rules nothing to find
  const bars = sideOf(phone.taken[0].read, {}, []).controls;
  expect(bars.filter((c) => !c.reached).map((c) => c.id)).toEqual([]);

  // and one that no state brings under a finger would pass the rules about a press unread
  for (const { taken } of [phone, narrow]) {
    const sides = taken.map(({ read }) => sideOf(read, {}, []));
    const pressed = new Set(
      sides
        .flatMap((s) => [s.controls, ...s.scrolled].flat().filter((c) => c.reached))
        .map((c) => c.id)
    );
    const drawn = new Set(sides.flatMap((s) => s.controls.map((c) => c.id)));
    expect([...drawn].filter((id) => !pressed.has(id))).toEqual([]);
  }

  view(`${VIEWS}/paint.touch-schema.txt`, `${schemaText(wide.model)}\n`);
  view(
    `${VIEWS}/paint.touch-sizes.txt`,
    sizesText(wide.sized, phone.taken, [], { spec: SPEC, size: "393x727" })
  );
  const title = "The touch rules on the paint app's touch shell";
  const runs = [
    ...wide.runs,
    ...small.runs.map(({ name, findings }) => ({ name: `${name}, at 360x640`, findings })),
  ];
  view(
    `${VIEWS}/paint.touch-findings.txt`,
    findingsByStatus(title, SPEC, runs, [
      "",
      "## the most controls a scope shows in one state, by role",
      ...buttonCounts(wide.model, phone.taken),
      "",
      "## what the reader found wrong or incomplete",
      ...issues,
    ])
  );
  expect(issues).toEqual(ISSUES);
});
