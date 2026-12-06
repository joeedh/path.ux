import { expect, test, type Page } from "@playwright/test";

import { schemaFromJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { evalPred, termsOf, type Pred, type Term } from "../../scripts/uxmodel/predicate";
import { PLAYWRIGHT_HOST } from "../location";
import { nextFrames } from "./app";
import { termValues } from "./uxmodel_dom";

// Each command's closed precondition in the paint app's model, held against what its canRun
// answers, in states driven through the running app. Run `pnpm run build` first

const READER_PAGE = `${PLAYWRIGHT_HOST}/paint/uxmodel/index.html`;

type Answer = { reason: string; later: boolean };
type ReaderWindow = {
  readPaintModel(): Promise<{ schema: unknown }>;
  refusals(ids: string[]): Promise<Record<string, Answer>>;
  useMemoryClipboard(): void;
  C: { screen?: { sareas: { area?: { view?: { canvas: HTMLCanvasElement } } }[] } };
};

const SAVE = ["app.save()", "app.save_as()"];
const STEP = ["brush.step_radius(dir=1)", "brush.step_radius(dir=-1)"];
// an active layer that is not locked
const LAYER = ["layer.duplicate()", "layer.clear()"];
// an editable vector layer with shapes selected
const SELECTED = [
  "shape.copy()",
  "shape.cut()",
  "shape.delete()",
  "shape.duplicate()",
  "shape.select_none()",
  "shape.translate(dx=-1)",
  "shape.translate(dx=1)",
  "shape.translate(dy=-1)",
  "shape.translate(dy=1)",
];
const ON_TOP = [...SAVE, ...STEP, ...LAYER, "layer.delete()", "layer.move(dir=-1)", "app.undo()"];

/** The commands whose model has a closed precondition, which the states below are checked on. */
const CLOSED = [
  ...SAVE,
  "app.undo()",
  "app.redo()",
  ...STEP,
  "brush.delete()",
  ...LAYER,
  "layer.delete()",
  "layer.move(dir=1)",
  "layer.move(dir=-1)",
  ...SELECTED,
  "shape.select_all()",
  "shape.order(dir=1)",
  "shape.order(dir=-1)",
];
const OPAQUE = [
  "shape.paste()",
  "view.zoom(dir=1)",
  "view.zoom(dir=-1)",
  "view.fit()",
  "view.actual_size()",
];

/** A step the page takes from the state before it, run inside the page by name. */
type Step =
  | "paint mode"
  | "shape mode"
  | "radius"
  | "exec"
  | "select first"
  | "lock"
  | "unlock, hide"
  | "show, middle active"
  | "bottom active"
  | "undo all"
  | "redo"
  | "undo"
  | "saving"
  | "fresh page"
  | "toggle active off"
  | "hide and lock"
  | "show and unlock"
  | "load no layers";

/**
 * The driven states in order, each entered from the one before, with the closed commands that
 * may run in it. Each list is written from the ops' canRun (paint/ops, scripts/simple/app_ops.ts).
 */
const STATES: { name: string; steps: [Step, string?][]; enabled: string[] }[] = [
  { name: "fresh, paint mode", steps: [], enabled: [...SAVE, ...STEP, "brush.delete()", ...LAYER] },
  {
    name   : "the brush at its largest",
    steps  : [["radius", "256"]],
    enabled: [...SAVE, "brush.step_radius(dir=-1)", "brush.delete()", ...LAYER],
  },
  {
    name   : "the brush at its smallest",
    steps  : [["radius", "1"]],
    enabled: [...SAVE, "brush.step_radius(dir=1)", "brush.delete()", ...LAYER],
  },
  {
    name   : "one brush",
    steps: [
      ["radius", "12"],
      ["exec", "brush.delete()"],
    ],
    enabled: [...SAVE, ...STEP, ...LAYER],
  },
  { name: "shape mode", steps: [["shape mode"]], enabled: [...SAVE, ...STEP, ...LAYER] },
  {
    name   : "a vector layer on top",
    steps  : [["exec", "layer.add(type='VECTOR')"]],
    enabled: ON_TOP,
  },
  {
    name   : "three shapes, the top one selected",
    steps: [
      ["exec", "shape.add(x1=10 y1=10 x2=60 y2=60)"],
      ["exec", "shape.add(x1=80 y1=10 x2=130 y2=60)"],
      ["exec", "shape.add(x1=150 y1=10 x2=200 y2=60)"],
    ],
    enabled: [...ON_TOP, "shape.select_all()", ...SELECTED, "shape.order(dir=-1)"],
  },
  {
    name   : "the bottom shape selected, and copied",
    steps  : [["select first"], ["exec", "shape.copy()"]],
    enabled: [...ON_TOP, "shape.select_all()", ...SELECTED, "shape.order(dir=1)"],
  },
  {
    name   : "nothing selected",
    steps  : [["exec", "shape.select_none()"]],
    enabled: [...ON_TOP, "shape.select_all()"],
  },
  {
    name   : "a selection on a locked layer",
    steps  : [["exec", "shape.select_all()"], ["lock"]],
    enabled: ON_TOP.filter((id) => id !== "layer.clear()"),
  },
  { name: "unlocked and hidden", steps: [["unlock, hide"]], enabled: ON_TOP },
  {
    name   : "the middle of three layers active",
    steps  : [["show, middle active"]],
    enabled: [...ON_TOP, "layer.move(dir=1)", "shape.select_all()"],
  },
  {
    name   : "a raster layer at the bottom active",
    steps  : [["bottom active"]],
    enabled: [...SAVE, ...STEP, ...LAYER, "layer.delete()", "layer.move(dir=1)", "app.undo()"],
  },
  {
    name   : "nothing to undo",
    steps  : [["undo all"]],
    enabled: [...SAVE, ...STEP, ...LAYER, "app.redo()"],
  },
  { name: "one step redone", steps: [["redo"]], enabled: [...ON_TOP, "app.redo()"] },
  {
    name   : "a save running",
    steps  : [["saving", "true"]],
    enabled: [...ON_TOP, "app.redo()"].filter((id) => !SAVE.includes(id)),
  },
  {
    name   : "paint mode, the save done",
    steps  : [["saving", "false"], ["paint mode"]],
    enabled: [...ON_TOP, "app.redo()"],
  },
  {
    name   : "one vector layer only, with no shapes",
    steps: [
      ["fresh page"],
      ["exec", "layer.add(type='VECTOR')"],
      ["bottom active"],
      ["exec", "layer.delete()"],
    ],
    enabled: [...SAVE, ...STEP, "brush.delete()", ...LAYER, "app.undo()"],
  },
  {
    name   : "the active shape toggled off, two of three selected",
    steps: [
      ["shape mode"],
      ["exec", "shape.add(x1=10 y1=10 x2=60 y2=60)"],
      ["exec", "shape.add(x1=80 y1=10 x2=130 y2=60)"],
      ["exec", "shape.add(x1=150 y1=10 x2=200 y2=60)"],
      ["exec", "shape.select_all()"],
      ["toggle active off"],
    ],
    enabled: [
      ...SAVE,
      ...STEP,
      "brush.delete()",
      ...LAYER,
      "app.undo()",
      "shape.select_all()",
      ...SELECTED,
      "shape.order(dir=1)",
    ],
  },
  {
    name   : "selected, hidden and locked at once",
    steps  : [["hide and lock"]],
    enabled: [...SAVE, ...STEP, "brush.delete()", "layer.duplicate()", "app.undo()"],
  },
  {
    name   : "undo all, then redo twice",
    steps  : [["show and unlock"], ["undo all"], ["redo"], ["redo"]],
    enabled: [...SAVE, ...STEP, "brush.delete()", ...LAYER, "app.undo()", "app.redo()"],
  },
  {
    name   : "delete a layer, undo, then move one",
    steps: [
      ["fresh page"],
      ["exec", "layer.add(type='VECTOR')"],
      ["exec", "layer.add(type='RASTER')"],
      ["exec", "layer.delete()"],
      ["undo"],
      ["exec", "layer.move(dir=-1)"],
    ],
    enabled: [
      ...SAVE,
      ...STEP,
      "brush.delete()",
      ...LAYER,
      "layer.delete()",
      "layer.move(dir=1)",
      "layer.move(dir=-1)",
      "app.undo()",
    ],
  },
  {
    name   : "a file with no layers, loaded",
    steps  : [["load no layers"]],
    enabled: [...SAVE, ...STEP, "brush.delete()"],
  },
];

/**
 * The closed commands no driven state shows on one side, with why that side is out of reach.
 * The keys are the command and the side the states never reach.
 */
const ONE_SIDED: Record<string, string> = {};

/** Takes one step inside the page. */
function takeStep(page: Page, step: Step, arg?: string) {
  return page.evaluate(
    async ([step, arg]) => {
      type Layer = { id: number; locked: boolean; visible: boolean };
      const C = (
        window as unknown as {
          C: {
            api: { execTool(ctx: unknown, path: string): Promise<unknown> };
            doc: {
              layers: Layer[];
              active?: Layer & { shapes?: { id: number }[] };
              setActiveLayer(id: number): void;
              setSelection(ids: number[], active: number): void;
            };
            tools: { mode: number; brush: { radius: number } };
            toolstack: { cur: number; undo(): Promise<void> | void; redo(): Promise<void> | void };
            state: {
              saveRunning: boolean;
              doc: unknown;
              saveFileSync(objects: undefined, args: object): unknown;
              loadFileSync(data: unknown, args: object): unknown;
            };
          };
        }
      ).C;
      const doc = C.doc;
      switch (step) {
        case "paint mode":
          await C.api.execTool(C, "toolmode.set(mode='PAINT')");
          break;
        case "shape mode":
          await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
          break;
        case "radius":
          C.tools.brush.radius = Number(arg);
          break;
        case "exec":
          await C.api.execTool(C, arg!);
          break;
        case "select first": {
          const first = doc.active!.shapes![0].id;
          doc.setSelection([first], first);
          break;
        }
        case "lock":
          doc.active!.locked = true;
          break;
        case "unlock, hide":
          doc.active!.locked = false;
          doc.active!.visible = false;
          break;
        case "show, middle active": {
          doc.active!.visible = true;
          const vector = doc.active!.id;
          await C.api.execTool(C, "layer.add(type='RASTER')");
          doc.setActiveLayer(vector);
          break;
        }
        case "bottom active":
          doc.setActiveLayer(doc.layers[0].id);
          break;
        case "undo all":
          while (C.toolstack.cur >= 0) {
            await C.toolstack.undo();
          }
          break;
        case "redo":
          await C.toolstack.redo();
          break;
        case "undo":
          await C.toolstack.undo();
          break;
        case "saving":
          C.state.saveRunning = arg === "true";
          break;
        case "toggle active off": {
          const Select = (
            C.api as unknown as {
              parseToolPath(path: string): new () => {
                inputs: {
                  ids: { setValue(v: number[]): void };
                  mode: { setValue(v: number): void };
                };
              };
            }
          ).parseToolPath("shape.select");
          const op = new Select();
          op.inputs.ids.setValue([(doc as unknown as { activeShape: number }).activeShape]);
          // SelectModes.TOGGLE (shape_ops.ts)
          op.inputs.mode.setValue(2);
          await (
            C.toolstack as unknown as { execTool(ctx: unknown, op: unknown): Promise<void> }
          ).execTool(C, op);
          break;
        }
        case "hide and lock":
          doc.active!.visible = false;
          doc.active!.locked = true;
          break;
        case "show and unlock":
          doc.active!.visible = true;
          doc.active!.locked = false;
          break;
        case "load no layers": {
          const Doc = doc.constructor as new (width: number, height: number) => unknown;
          C.state.doc = new Doc(16, 8);
          const data = C.state.saveFileSync(undefined, { doScreen: false });
          C.state.loadFileSync(data, { doScreen: false });
          break;
        }
        case "fresh page":
          // taken in the test, which loads the page again
          break;
      }
    },
    [step, arg] as const
  );
}

async function openReader(page: Page) {
  await page.goto(READER_PAGE);
  await page.waitForFunction(() =>
    (window as unknown as Partial<ReaderWindow>).C?.screen?.sareas.some(
      (s) => s.area?.view?.canvas.width
    )
  );
  await nextFrames(page);
}

/** Each term's value as the model reads it. A list reads as its members' keys, in order. */
async function envOf(page: Page, terms: readonly Term[]) {
  const raw = await termValues(
    page,
    terms.map((t) => t.path)
  );
  return (term: Term): unknown => {
    const text = raw[term.path];
    if (text === undefined || text.startsWith("throws")) {
      throw new Error(`the term ${term.path} does not read: ${text}`);
    }
    if (term.type.t === "enum") {
      throw new Error(`the term ${term.path} is an enum, which this check does not map`);
    }
    return JSON.parse(text) as unknown;
  };
}

test("each closed precondition agrees with canRun in every driven state", async ({ page }) => {
  test.setTimeout(120_000);
  await openReader(page);
  const output = await page.evaluate(() => (window as unknown as ReaderWindow).readPaintModel());
  const { model } = schemaFromJSON(output.schema as never, {
    protocols: [Selection],
    terms    : [],
  });

  // the model's commands split into the closed ones and the opaque ones, as the lists say
  const requires = new Map<string, Pred>();
  for (const command of model.commands.values()) {
    if (command.requires !== undefined) {
      requires.set(command.id, command.requires);
    }
  }
  expect([...requires.keys()].sort()).toEqual([...CLOSED].sort());
  const opaque = [...model.commands.values()].filter((c) => c.opaque).map((c) => c.id);
  expect(opaque.sort()).toEqual([...OPAQUE].sort());
  const invariants = model.guarantees.flatMap((g) => (g.kind === "invariant" ? [g] : []));
  expect(invariants.map((g) => g.id)).toEqual(["selection-on-active-layer", "has-a-brush"]);
  const terms = [
    ...new Set(
      [...requires.values(), ...invariants.map((g) => g.holds)].flatMap((p) => termsOf(p))
    ),
  ];

  // the app left as the reader left it is changed, so the states start from a fresh page
  await openReader(page);
  await page.evaluate(() => (window as unknown as ReaderWindow).useMemoryClipboard());

  const seen = new Map(CLOSED.map((id) => [id, new Set<boolean>()]));
  const mismatches: string[] = [];
  const pasteAnswers: Answer[] = [];
  for (const state of STATES) {
    for (const [step, arg] of state.steps) {
      if (step === "fresh page") {
        await openReader(page);
        await page.evaluate(() => (window as unknown as ReaderWindow).useMemoryClipboard());
      } else {
        await takeStep(page, step, arg);
      }
    }
    await nextFrames(page);
    const answers = await page.evaluate(
      (ids) => (window as unknown as ReaderWindow).refusals(ids),
      [...CLOSED, ...OPAQUE]
    );
    const env = await envOf(page, terms);

    for (const id of CLOSED) {
      const expected = state.enabled.includes(id);
      const app = answers[id].reason === "";
      const predicted = evalPred(requires.get(id)!, env);
      seen.get(id)!.add(predicted);
      expect(answers[id].later, `${id} answers at once`).toBe(false);
      if (app !== expected) {
        mismatches.push(`${state.name}: ${id} canRun says ${app}, the table ${expected}`);
      }
      if (predicted !== app) {
        mismatches.push(
          `${state.name}: ${id} requires is ${predicted}, canRun ${app} (${answers[id].reason})`
        );
      }
    }
    for (const inv of invariants) {
      expect(evalPred(inv.holds, env), `${inv.id} in ${state.name}`).toBe(true);
    }
    pasteAnswers.push(answers["shape.paste()"]);
  }
  expect(mismatches).toEqual([]);

  // each closed precondition is seen both true and false, or the list says why one side is not
  const oneSided = [...seen].flatMap(([id, sides]) =>
    sides.size === 2 ? [] : [`${id} ${String(!sides.has(false) ? false : true)}`]
  );
  expect(oneSided.sort()).toEqual(Object.keys(ONE_SIDED).sort());

  // paste refuses at once on the layer, and otherwise answers later from the clipboard, which no
  // term holds: on the same editable layer it refuses before the copy and may run after it
  expect(pasteAnswers.filter((a) => !a.later).every((a) => a.reason !== "")).toBe(true);
  const copied = STATES.findIndex((s) => s.steps.some(([, arg]) => arg === "shape.copy()"));
  const before = pasteAnswers[copied - 1];
  expect(before.later && before.reason !== "").toBe(true);
  expect(pasteAnswers[copied]).toEqual({ reason: "", later: true });
});
