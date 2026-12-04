import { Selection } from "../library";
import { machine, row } from "../machine";
import { App, Editor, keymap, tool, type EditorBuilder, type TextField } from "../mockhost/host";
import { scope } from "../model";
import { and, eq, fact, is, nonEmpty, not, state, type Term } from "../predicate";
import {
  bool,
  enumOf,
  kind,
  optional,
  orderedSet,
  ref,
  setOf,
  variant,
  type VariantValue,
} from "../types";

export const Shape = kind("Shape");

const ShapeType = enumOf("ShapeType", "rect", "ellipse");
const ToolMode = variant("ToolMode", { Select: {}, Draw: { shape: ShapeType } });

/** The document state the model can see. */
export const S = {
  mode        : state("doc.mode", ToolMode),
  shapes      : state("doc.shapes", setOf(ref(Shape))),
  selection   : state("doc.selection", orderedSet(ref(Shape))),
  active      : state("doc.active", optional(ref(Shape))),
  hasClipboard: state("doc.hasClipboard", bool),
};

/**
 * What the canvas works out about one touch before any machine sees it. The cancel zone is a
 * strip drawn while a drag is under way; letting go over it calls the drag off.
 */
export const P = {
  target: fact("pointer.target", enumOf("CanvasTarget", "shape", "empty", "cancelZone")),
};

export interface ShapeData {
  id: string;
  type: "rect" | "ellipse";
  label: string;
  x: number;
}

export class DiagramDoc {
  shapes = new Map<string, ShapeData>();
  selection = new Set<string>();
  active?: string;
  mode: VariantValue = { tag: "Select" };
  clipboard: ShapeData[] = [];
  saved = true;
  /** Called with each piece of watched state as it changes. */
  changed: (term: Term) => void = () => {};
  private nextId = 1;

  add(type: ShapeData["type"], label = ""): ShapeData {
    const shape = { id: `s${this.nextId++}`, type, label, x: 0 };
    this.shapes.set(shape.id, shape);
    this.saved = false;
    return shape;
  }

  select(ids: Iterable<string>) {
    this.selection = new Set(ids);
    this.active = [...this.selection].at(-1);
    this.changed(S.selection);
    this.changed(S.active);
  }

  deleteSelected() {
    for (const id of this.selection) {
      this.shapes.delete(id);
    }
    this.select([]);
    this.saved = false;
  }
}

const selectionOnly = [S.selection, S.active];

export const SelectAll = tool({
  id      : "diagram.select_all",
  name    : "Select All",
  requires: nonEmpty(S.shapes),
  refuse  : "There is nothing to select.",
  writes  : selectionOnly,
  run     : (doc: DiagramDoc) => doc.select(doc.shapes.keys()),
});

export const SelectNone = tool({
  id      : "diagram.select_none",
  name    : "Select None",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
  writes  : selectionOnly,
  run     : (doc: DiagramDoc) => doc.select([]),
});

export const InvertSelection = tool({
  id      : "diagram.invert_selection",
  name    : "Invert Selection",
  requires: nonEmpty(S.shapes),
  refuse  : "There is nothing to select.",
  writes  : selectionOnly,
  run: (doc: DiagramDoc) =>
    doc.select([...doc.shapes.keys()].filter((id) => !doc.selection.has(id))),
});

/** Runs from a row of the outline, which passes the shape the row stands for. */
export const SelectOnly = tool({
  id    : "diagram.select_only",
  name  : "Select",
  writes: selectionOnly,
  run   : (doc: DiagramDoc, shape?: string) => doc.select(shape === undefined ? [] : [shape]),
});

export const DeleteSelected = tool({
  id      : "diagram.delete",
  name    : "Delete",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
  writes  : [S.shapes, ...selectionOnly],
  run     : (doc: DiagramDoc) => doc.deleteSelected(),
});

export const Duplicate = tool({
  id      : "diagram.duplicate",
  name    : "Duplicate",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
  run: (doc: DiagramDoc) => {
    const copies = [...doc.selection].map((id) => {
      const from = doc.shapes.get(id)!;
      return doc.add(from.type, from.label).id;
    });
    doc.select(copies);
  },
});

export const Copy = tool({
  id      : "diagram.copy",
  name    : "Copy",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
  writes  : [S.hasClipboard],
  run: (doc: DiagramDoc) => {
    doc.clipboard = [...doc.selection].map((id) => ({ ...doc.shapes.get(id)! }));
  },
});

// availability is decided in code here, so the model sees only the declared read
export const Paste = tool({
  id    : "diagram.paste",
  name  : "Paste",
  canRun: (doc: DiagramDoc) =>
    doc.clipboard.length > 0 ? true : { reason: "The clipboard is empty." },
  reads : [S.hasClipboard],
  run: (doc: DiagramDoc) => {
    doc.select(doc.clipboard.map((shape) => doc.add(shape.type, shape.label).id));
  },
});

export const DrawRect = tool({
  id    : "diagram.draw_rect",
  name  : "Draw Rectangle",
  writes: [S.mode],
  run: (doc: DiagramDoc) => {
    doc.mode = { tag: "Draw", shape: "rect" };
  },
});

export const DrawEllipse = tool({
  id    : "diagram.draw_ellipse",
  name  : "Draw Ellipse",
  writes: [S.mode],
  run: (doc: DiagramDoc) => {
    doc.mode = { tag: "Draw", shape: "ellipse" };
  },
});

export const ExitDraw = tool({
  id      : "diagram.exit_draw",
  name    : "Stop Drawing",
  requires: is(S.mode, "Draw"),
  refuse  : "No drawing tool is active.",
  writes  : [S.mode],
  run: (doc: DiagramDoc) => {
    doc.mode = { tag: "Select" };
  },
});

export const PlaceShape = tool({
  id      : "diagram.place_shape",
  name    : "Place Shape",
  requires: is(S.mode, "Draw"),
  refuse  : "Pick a drawing tool first.",
  run: (doc: DiagramDoc) => {
    const placed = doc.add(doc.mode.shape as ShapeData["type"]);
    doc.select([placed.id]);
  },
});

export const Save = tool({
  id    : "diagram.save",
  name  : "Save",
  writes: [],
  run: (doc: DiagramDoc) => {
    doc.saved = true;
  },
});

const DrawKeys = keymap(
  "canvas.draw",
  [
    ["Escape", ExitDraw],
    ["Enter", PlaceShape],
  ],
  is(S.mode, "Draw")
);

const CanvasKeys = keymap("canvas", [
  ["ctrl+A", SelectAll],
  ["Escape", SelectNone],
  ["Delete", DeleteSelected],
  ["ctrl+D", Duplicate],
  ["ctrl+C", Copy],
  ["ctrl+V", Paste],
  ["R", DrawRect],
  ["E", DrawEllipse],
]);

const OutlineKeys = keymap("outline", [
  ["ctrl+A", SelectAll],
  ["Escape", SelectNone],
  ["Delete", DeleteSelected],
]);

const ScreenKeys = keymap("screen", [["ctrl+S", Save]]);

/** Every control a finger presses is this large on its shorter side. */
const TOUCH_SIZE = { size: 48 };

/** One touch event on the canvas, as the test or the windowing layer supplies it. */
export interface CanvasEvent {
  /** The shape under the finger. */
  readonly shape?: string;
  /** True when the finger is over the cancel zone. */
  readonly overCancelZone?: boolean;
  /** How far the finger moved since the last event. */
  readonly dx?: number;
}

const onShape = eq(P.target, "shape");

/** While a drawing tool is active, a touch places a shape wherever it lands. */
export const DrawMachine = machine(
  "canvas.draw",
  "idle",
  [row("idle", "press", "idle", { command: PlaceShape.id })],
  is(S.mode, "Draw")
);

/**
 * Picking and moving by touch. A tap picks one shape and a long press adds a shape to the
 * selection or takes it out. A drag moves the selection, and letting go over the cancel zone
 * puts it back. Nothing changes until the finger lifts, holds or moves.
 */
export const PickMachine = machine("canvas.pick", "idle", [
  row("idle", "press", "pressed", { when: onShape, does: "remember" }),
  row("idle", "press", "idle", {
    when   : and(not(onShape), nonEmpty(S.selection)),
    command: SelectNone.id,
  }),
  row("idle", "press", "idle", { when: not(onShape) }),
  row("pressed", "release", "idle", { does: "pick" }),
  row("pressed", "hold", "idle", { does: "toggle" }),
  row("pressed", "move", "dragging", { does: "beginMove" }),
  row("pressed", "cancel", "idle", { restores: true }),
  row("dragging", "move", "dragging", { does: "moveBy" }),
  row("dragging", "release", "idle", {
    when    : eq(P.target, "cancelZone"),
    does    : "restore",
    restores: true,
  }),
  row("dragging", "release", "idle"),
  row("dragging", "cancel", "idle", { does: "restore", restores: true }),
]);

/** The drawing surface: shapes, a toolbar, four menus and a field for the active shape's label. */
export class CanvasEditor extends Editor<DiagramDoc> {
  readonly scope = scope("canvas", "Canvas");
  label!: TextField;
  view!: string;
  private pressed = "";
  private selectionBefore: string[] = [];
  private positionsBefore = new Map<string, number>();

  // a drawing tool's keys come first, so Escape leaves the tool before it clears the selection
  keymaps() {
    return [DrawKeys, CanvasKeys];
  }

  build(ux: EditorBuilder<DiagramDoc>) {
    const doc = ux.ctx;
    const moveBy = (event: CanvasEvent) => {
      for (const id of doc.selection) {
        doc.shapes.get(id)!.x += event.dx ?? 0;
      }
    };

    // the two drawing tools moved to a menu so that the toolbar fits; stopping stays in view
    ux.toolbar(TOUCH_SIZE).tool(SelectAll).tool(SelectNone).tool(DeleteSelected).tool(ExitDraw);

    ux.menu("file", "File", TOUCH_SIZE).tool(Save);
    ux.menu("draw", "Draw", TOUCH_SIZE).tool(DrawRect).tool(DrawEllipse);
    ux.menu("select", "Select", TOUCH_SIZE).tool(SelectAll).tool(SelectNone).tool(InvertSelection);
    ux.menu("edit", "Edit", TOUCH_SIZE).tool(Copy).tool(Paste).tool(Duplicate).tool(DeleteSelected);

    this.label = ux.textField("label", "Label", TOUCH_SIZE);

    this.view = ux.surface<CanvasEvent>("view", {
      facts: (event) =>
        new Map<Term, unknown>([
          [
            P.target,
            event.overCancelZone ? "cancelZone" : event.shape === undefined ? "empty" : "shape",
          ],
        ]),
      machines: [
        [DrawMachine, {}],
        [
          PickMachine,
          {
            remember: (event) => {
              this.pressed = event.shape!;
              this.selectionBefore = [...doc.selection];
              this.positionsBefore.clear();
            },
            pick     : () => doc.select([this.pressed]),
            toggle: () => {
              const next = new Set(doc.selection);
              if (!next.delete(this.pressed)) {
                next.add(this.pressed);
              }
              doc.select(next);
            },
            beginMove: (event) => {
              if (!doc.selection.has(this.pressed)) {
                doc.select([this.pressed]);
              }
              this.positionsBefore = new Map(
                [...doc.selection].map((id) => [id, doc.shapes.get(id)!.x])
              );
              moveBy(event);
            },
            moveBy,
            restore: () => {
              for (const [id, x] of this.positionsBefore) {
                doc.shapes.get(id)!.x = x;
              }
              this.positionsBefore.clear();
              doc.select(this.selectionBefore);
            },
          },
        ],
      ],
    });

    ux.implement(Selection, {
      kind   : Shape,
      state  : { items: S.selection, active: S.active, all: S.shapes },
      actions: { selectAll: SelectAll, selectNone: SelectNone },
    });

    ux.waive({
      rule   : "house.every-command-is-visible",
      subject: PlaceShape.id,
      why    : "Placing a shape is the press itself; the drawing tools that arm it are buttons.",
    });

    ux.guarantee({
      kind   : "enabled",
      id     : "canvas.delete-works-on-a-selection",
      why    : "Delete must never refuse while something is selected.",
      command: DeleteSelected.id,
      when   : nonEmpty(S.selection),
      expect : true,
    });
    ux.guarantee({
      kind   : "enabled",
      id     : "canvas.select-all-works-on-a-selection",
      why    : "If something is selected then something exists, so Select All must be offered.",
      command: SelectAll.id,
      when   : nonEmpty(S.selection),
      expect : true,
    });
    ux.guarantee({
      kind   : "enabled",
      id     : "canvas.no-placing-outside-a-drawing-tool",
      why    : "Enter must not create shapes while the user is selecting.",
      command: PlaceShape.id,
      when   : is(S.mode, "Select"),
      expect : false,
    });
    ux.guarantee({
      kind   : "enabled",
      id     : "canvas.paste-works-with-a-clipboard",
      why    : "Paste must be offered whenever the clipboard holds something.",
      command: Paste.id,
      when   : eq(S.hasClipboard, true),
      expect : true,
    });
  }
}

/** A list with one row for each shape. It shows the same selection as the canvas. */
export class OutlineEditor extends Editor<DiagramDoc> {
  readonly scope = scope("outline", "Outline");

  keymaps() {
    return [OutlineKeys];
  }

  build(ux: EditorBuilder<DiagramDoc>) {
    ux.toolbar(TOUCH_SIZE).tool(SelectAll).tool(SelectNone);
    ux.items(Shape, S.shapes, SelectOnly, TOUCH_SIZE);

    ux.implement(Selection, {
      kind   : Shape,
      state  : { items: S.selection, active: S.active, all: S.shapes },
      actions: { selectAll: SelectAll, selectNone: SelectNone },
    });
  }
}

export function makeTouchDiagramApp() {
  const doc = new DiagramDoc();
  const app = new App(doc);
  const canvas = new CanvasEditor();
  const outline = new OutlineEditor();
  doc.changed = (term) => app.notify(term);

  app
    .state(S.mode, () => doc.mode)
    .state(S.shapes, () => new Set(doc.shapes.keys()))
    .state(S.selection, () => doc.selection, { watched: true })
    .state(S.active, () => doc.active, { watched: true })
    .state(S.hasClipboard, () => doc.clipboard.length > 0);

  app.add(canvas).add(outline).setScreenKeymap(ScreenKeys);
  return { app, doc, canvas, outline };
}
