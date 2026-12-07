import { type Page } from "@playwright/test";

import { PLAYWRIGHT_HOST } from "../location";
import { nextFrames } from "./app";
import { gotoApp } from "./spec_traces";

// The states the paint app is driven through to test its model, shared by the requires spec and
// the snapshot spec. Run `pnpm run build` first

export const READER_PAGE = `${PLAYWRIGHT_HOST}/paint/uxmodel/index.html`;

type Answer = { reason: string; later: boolean };
export type ReaderWindow = {
  readPaintModel(): Promise<{ schema: unknown }>;
  refusals(ids: string[]): Promise<Record<string, Answer>>;
  useMemoryClipboard(delay?: number): void;
  C: { screen?: { sareas: { area?: { view?: { canvas: HTMLCanvasElement } } }[] } };
};

export const SAVE = ["app.save()", "app.save_as()"];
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
// an editable raster layer, and an editable vector layer, active; what the canvas's gestures run
const PAINTS = ["paint.stroke"];
const DRAWS = ["shape.add"];
const ON_TOP = [...SAVE, ...STEP, ...LAYER, "layer.delete()", "layer.move(dir=-1)", "app.undo()"];
/** `ids` with an empty active layer, which Clear Layer refuses (F17). */
const empty = (ids: string[]) => ids.filter((id) => id !== "layer.clear()");

/** The commands whose model has a closed precondition, which the states below are checked on. */
export const CLOSED = [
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
  // run by the canvas's gestures, with no arguments in the id
  "paint.stroke",
  "shape.add",
];
export const OPAQUE = [
  "shape.paste()",
  "view.zoom(dir=1)",
  "view.zoom(dir=-1)",
  "view.fit()",
  "view.actual_size()",
  // a gesture's ids are the shapes the pointer found
  "shape.select",
  "shape.translate",
];

/** A step the page takes from the state before it, run inside the page by name. */
export type Step =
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
  | "load no layers"
  | "load no brushes"
  | "paint a pixel";

/**
 * The driven states in order, each entered from the one before, with the closed commands that
 * may run in it. Each list is written from the ops' canRun (paint/ops, scripts/simple/app_ops.ts).
 */
export const STATES: { name: string; steps: [Step, string?][]; enabled: string[] }[] = [
  {
    name   : "fresh, paint mode",
    steps  : [],
    enabled: empty([...SAVE, ...STEP, "brush.delete()", ...LAYER, ...PAINTS]),
  },
  {
    name   : "the brush at its largest",
    steps  : [["radius", "256"]],
    enabled: empty([...SAVE, "brush.step_radius(dir=-1)", "brush.delete()", ...LAYER, ...PAINTS]),
  },
  {
    name   : "the brush at its smallest",
    steps  : [["radius", "1"]],
    enabled: empty([...SAVE, "brush.step_radius(dir=1)", "brush.delete()", ...LAYER, ...PAINTS]),
  },
  {
    name   : "one brush",
    steps: [
      ["radius", "12"],
      ["exec", "brush.delete()"],
    ],
    // deleting a brush is an undo step (F20)
    enabled: empty([...SAVE, ...STEP, ...LAYER, "app.undo()", ...PAINTS]),
  },
  {
    name   : "shape mode",
    steps  : [["shape mode"]],
    enabled: empty([...SAVE, ...STEP, ...LAYER, "app.undo()", ...PAINTS]),
  },
  {
    name   : "a vector layer on top",
    steps  : [["exec", "layer.add(type='VECTOR')"]],
    enabled: empty([...ON_TOP, ...DRAWS]),
  },
  {
    name   : "three shapes, the top one selected",
    steps: [
      ["exec", "shape.add(x1=10 y1=10 x2=60 y2=60)"],
      ["exec", "shape.add(x1=80 y1=10 x2=130 y2=60)"],
      ["exec", "shape.add(x1=150 y1=10 x2=200 y2=60)"],
    ],
    enabled: [...ON_TOP, "shape.select_all()", ...SELECTED, "shape.order(dir=-1)", ...DRAWS],
  },
  {
    name   : "the bottom shape selected, and copied",
    steps  : [["select first"], ["exec", "shape.copy()"]],
    enabled: [...ON_TOP, "shape.select_all()", ...SELECTED, "shape.order(dir=1)", ...DRAWS],
  },
  {
    name   : "nothing selected",
    steps  : [["exec", "shape.select_none()"]],
    enabled: [...ON_TOP, "shape.select_all()", ...DRAWS],
  },
  {
    name   : "a selection on a locked layer",
    steps  : [["exec", "shape.select_all()"], ["lock"]],
    enabled: empty(ON_TOP),
  },
  { name: "unlocked and hidden", steps: [["unlock, hide"]], enabled: ON_TOP },
  {
    name   : "the middle of three layers active",
    steps  : [["show, middle active"]],
    enabled: [...ON_TOP, "layer.move(dir=1)", "shape.select_all()", ...DRAWS],
  },
  {
    name   : "a raster layer at the bottom active",
    steps  : [["bottom active"]],
    enabled: empty([
      ...SAVE,
      ...STEP,
      ...LAYER,
      "layer.delete()",
      "layer.move(dir=1)",
      "app.undo()",
      ...PAINTS,
    ]),
  },
  {
    name   : "nothing to undo",
    steps  : [["undo all"]],
    // the brush delete is undone too (F20)
    enabled: empty([...SAVE, ...STEP, "brush.delete()", ...LAYER, "app.redo()", ...PAINTS]),
  },
  {
    // the brush delete, then the vector layer
    name   : "two steps redone",
    steps  : [["redo"], ["redo"]],
    enabled: empty([...ON_TOP, "app.redo()", ...DRAWS]),
  },
  {
    name   : "a save running",
    steps  : [["saving", "true"]],
    enabled: empty([...[...ON_TOP, "app.redo()"].filter((id) => !SAVE.includes(id)), ...DRAWS]),
  },
  {
    name   : "paint mode, the save done",
    steps  : [["saving", "false"], ["paint mode"]],
    enabled: empty([...ON_TOP, "app.redo()", ...DRAWS]),
  },
  {
    name   : "one vector layer only, with no shapes",
    steps: [
      ["fresh page"],
      ["exec", "layer.add(type='VECTOR')"],
      ["bottom active"],
      ["exec", "layer.delete()"],
    ],
    enabled: empty([...SAVE, ...STEP, "brush.delete()", ...LAYER, "app.undo()", ...DRAWS]),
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
      ...DRAWS,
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
    // the second redo deletes the raster layer the delete first took, not the active one (F16)
    enabled: empty([
      ...SAVE,
      ...STEP,
      "brush.delete()",
      ...LAYER,
      "app.undo()",
      "app.redo()",
      ...DRAWS,
    ]),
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
    enabled: empty([
      ...SAVE,
      ...STEP,
      "brush.delete()",
      ...LAYER,
      "layer.delete()",
      "layer.move(dir=1)",
      "layer.move(dir=-1)",
      "app.undo()",
      ...PAINTS,
    ]),
  },
  // the app repairs a file with no layers or no brushes as it loads (F2)
  {
    name   : "a file with no layers, loaded and repaired",
    steps  : [["load no layers"]],
    enabled: empty([...SAVE, ...STEP, "brush.delete()", ...LAYER, ...PAINTS]),
  },
  {
    name   : "a file with no brushes, loaded and repaired",
    steps  : [["fresh page"], ["load no brushes"]],
    enabled: empty([...SAVE, ...STEP, "brush.delete()", ...LAYER, ...PAINTS]),
  },
  // the one raster layer with a pixel painted, which Clear Layer may clear (F17)
  {
    name   : "a painted raster layer",
    steps  : [["fresh page"], ["paint a pixel"]],
    enabled: [...SAVE, ...STEP, "brush.delete()", ...LAYER, ...PAINTS],
  },
];

/**
 * A state for each entry of the adapter's `brokenByLoading` table, keyed by the invariant a
 * loaded file breaks, each entered from a fresh page.
 */
export const BROKEN_BY_LOADING: Record<string, { name: string; steps: [Step, string?][] }> = {};

/** Takes one step inside the page. */
export function takeStep(page: Page, step: Step, arg?: string) {
  return page.evaluate(
    async ([step, arg]) => {
      type Layer = { id: number; locked: boolean; visible: boolean };
      const C = (
        window as unknown as {
          C: {
            api: { execTool(ctx: unknown, path: string): Promise<unknown>; notifyChange(): void };
            doc: {
              layers: Layer[];
              active?: Layer & {
                shapes?: { id: number }[];
                pixels?: Uint8ClampedArray;
                markDirty?(rect: { x1: number; y1: number; x2: number; y2: number }): void;
              };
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
        case "paint a pixel":
          // as a dab writes, with no undo step: an opaque pixel, then the layer marked dirty
          doc.active!.pixels![3] = 255;
          doc.active!.markDirty!({ x1: 0, y1: 0, x2: 1, y2: 1 });
          C.api.notifyChange();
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
        case "load no brushes": {
          const Tools = C.tools.constructor as unknown as {
            create(): { brushes: unknown[]; activeBrush: number };
          };
          const tools = Tools.create();
          tools.brushes = [];
          tools.activeBrush = -1;
          (C.state as unknown as { tools: unknown }).tools = tools;
          const data = C.state.saveFileSync(undefined, { doScreen: false });
          C.state.loadFileSync(data, { doScreen: false });
          break;
        }
        case "fresh page":
          // taken in the test, which loads the page again
          break;
      }
      // the raw writes above stand in for the app's own edits, which notify
      C.api.notifyChange();
    },
    [step, arg] as const
  );
}

export async function openReader(page: Page) {
  await gotoApp(page, READER_PAGE);
  await page.waitForFunction(() =>
    (window as unknown as Partial<ReaderWindow>).C?.screen?.sareas.some(
      (s) => s.area?.view?.canvas.width
    )
  );
  await nextFrames(page);
}
