import { Selection } from "../library";
import { App, Editor, keymap, tool, type EditorBuilder, type TextField } from "../mockhost/host";
import { scope } from "../model";
import { eq, is, nonEmpty, state } from "../predicate";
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

// ---------------------------------------------------------------------------------------------
// Kinds and state
// ---------------------------------------------------------------------------------------------

export const Shape = kind("Shape");

const ShapeType = enumOf("ShapeType", "rect", "ellipse");
const ToolMode = variant("ToolMode", { Select: {}, Draw: { shape: ShapeType } });

export const S = {
  mode        : state("doc.mode", ToolMode),
  shapes      : state("doc.shapes", setOf(ref(Shape))),
  selection   : state("doc.selection", orderedSet(ref(Shape))),
  active      : state("doc.active", optional(ref(Shape))),
  hasClipboard: state("doc.hasClipboard", bool),
};

// ---------------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------------

export interface ShapeData {
  id: string;
  type: "rect" | "ellipse";
  label: string;
}

export class DiagramDoc {
  shapes = new Map<string, ShapeData>();
  selection = new Set<string>();
  active?: string;
  mode: VariantValue = { tag: "Select" };
  clipboard: ShapeData[] = [];
  saved = true;
  private nextId = 1;

  add(type: ShapeData["type"], label = ""): ShapeData {
    const shape = { id: `s${this.nextId++}`, type, label };
    this.shapes.set(shape.id, shape);
    this.saved = false;
    return shape;
  }

  select(ids: Iterable<string>) {
    this.selection = new Set(ids);
    this.active = [...this.selection].at(-1);
  }

  deleteSelected() {
    for (const id of this.selection) {
      this.shapes.delete(id);
    }
    this.select([]);
    this.saved = false;
  }
}

// ---------------------------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------------------------

export const SelectAll = tool({
  id      : "diagram.select_all",
  name    : "Select All",
  requires: nonEmpty(S.shapes),
  refuse  : "There is nothing to select.",
  run     : (doc: DiagramDoc) => doc.select(doc.shapes.keys()),
});

export const SelectNone = tool({
  id      : "diagram.select_none",
  name    : "Select None",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
  run     : (doc: DiagramDoc) => doc.select([]),
});

export const InvertSelection = tool({
  id      : "diagram.invert_selection",
  name    : "Invert Selection",
  requires: nonEmpty(S.shapes),
  refuse  : "There is nothing to select.",
  run: (doc: DiagramDoc) =>
    doc.select([...doc.shapes.keys()].filter((id) => !doc.selection.has(id))),
});

export const DeleteSelected = tool({
  id      : "diagram.delete",
  name    : "Delete",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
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
  id  : "diagram.draw_rect",
  name: "Draw Rectangle",
  run: (doc: DiagramDoc) => {
    doc.mode = { tag: "Draw", shape: "rect" };
  },
});

export const DrawEllipse = tool({
  id  : "diagram.draw_ellipse",
  name: "Draw Ellipse",
  run: (doc: DiagramDoc) => {
    doc.mode = { tag: "Draw", shape: "ellipse" };
  },
});

export const ExitDraw = tool({
  id      : "diagram.exit_draw",
  name    : "Stop Drawing",
  requires: is(S.mode, "Draw"),
  refuse  : "No drawing tool is active.",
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
  id  : "diagram.save",
  name: "Save",
  run: (doc: DiagramDoc) => {
    doc.saved = true;
  },
});

// ---------------------------------------------------------------------------------------------
// Keymaps
// ---------------------------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------------------------
// Editors
// ---------------------------------------------------------------------------------------------

/** The drawing surface: shapes, a toolbar, two menus and a field for the active shape's label. */
export class CanvasEditor extends Editor<DiagramDoc> {
  readonly scope = scope("canvas", "Canvas");
  label!: TextField;

  // a drawing tool's keys come first, so Escape leaves the tool before it clears the selection
  keymaps() {
    return [DrawKeys, CanvasKeys];
  }

  build(ux: EditorBuilder<DiagramDoc>) {
    ux.toolbar()
      .tool(SelectAll)
      .tool(SelectNone)
      .tool(DeleteSelected)
      .tool(DrawRect)
      .tool(DrawEllipse);

    ux.menu("select", "Select").tool(SelectAll).tool(SelectNone).tool(InvertSelection);
    ux.menu("edit", "Edit").tool(Copy).tool(Paste).tool(Duplicate).tool(DeleteSelected);

    this.label = ux.textField("label", "Label");

    ux.implement(Selection, {
      kind   : Shape,
      state  : { items: S.selection, active: S.active, all: S.shapes },
      actions: { selectAll: SelectAll, selectNone: SelectNone },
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

/** A list of every shape. It shows the same selection as the canvas. */
export class OutlineEditor extends Editor<DiagramDoc> {
  readonly scope = scope("outline", "Outline");

  keymaps() {
    return [OutlineKeys];
  }

  build(ux: EditorBuilder<DiagramDoc>) {
    ux.toolbar().tool(SelectAll).tool(SelectNone);

    ux.implement(Selection, {
      kind   : Shape,
      state  : { items: S.selection, active: S.active, all: S.shapes },
      actions: { selectAll: SelectAll, selectNone: SelectNone },
    });
  }
}

// ---------------------------------------------------------------------------------------------
// The application
// ---------------------------------------------------------------------------------------------

export function makeDiagramApp() {
  const doc = new DiagramDoc();
  const app = new App(doc);
  const canvas = new CanvasEditor();
  const outline = new OutlineEditor();

  app
    .state(S.mode, () => doc.mode)
    .state(S.shapes, () => new Set(doc.shapes.keys()))
    .state(S.selection, () => doc.selection)
    .state(S.active, () => doc.active)
    .state(S.hasClipboard, () => doc.clipboard.length > 0);

  app.add(canvas).add(outline).setScreenKeymap(ScreenKeys);
  return { app, doc, canvas, outline };
}
