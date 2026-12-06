import { Editor, keymap, App, tool, type EditorBuilder } from "../mockhost/host";
import { scope, type ScopeDef } from "../model";
import { eq, not, state } from "../predicate";
import { bool, enumOf } from "../types";
import { CanvasEditor, DiagramDoc, OutlineEditor, S, Save } from "./diagram";

/** The state each canvas holds for itself, one value for each instance. */
export const V = {
  zoom: state("view.zoom", enumOf("Zoom", "1", "2", "4"), { instanceOf: "canvas" }),
  grid: state("view.grid", bool, { instanceOf: "canvas" }),
};

interface View {
  zoom: "1" | "2" | "4";
  grid: boolean;
}

/** A diagram shown in two canvases at once, each with its own zoom and grid. */
export class SplitDoc extends DiagramDoc {
  readonly views = new Map<string, View>();
  /** The canvas in use, which the host keeps. */
  inUse: () => string | undefined = () => undefined;
  /** The canvas opened last. */
  lastOpened?: string;
  /** False makes the view commands act on the canvas opened last, not the one in use. */
  honest = true;

  view(): View | undefined {
    return this.views.get((this.honest ? this.inUse() : this.lastOpened) ?? "");
  }
}

const split = (doc: DiagramDoc) => doc as SplitDoc;

export const ZoomIn = tool({
  id      : "view.zoom_in",
  name    : "Zoom In",
  requires: not(eq(V.zoom, "4")),
  reads   : [V.zoom],
  writes  : [V.zoom],
  run: (doc: DiagramDoc) => {
    const view = split(doc).view();
    if (view !== undefined) {
      view.zoom = view.zoom === "1" ? "2" : "4";
    }
  },
});

export const ZoomReset = tool({
  id    : "view.zoom_reset",
  name  : "Actual Size",
  writes: [V.zoom],
  run: (doc: DiagramDoc) => {
    const view = split(doc).view();
    if (view !== undefined) {
      view.zoom = "1";
    }
  },
});

export const ToggleGrid = tool({
  id    : "view.grid",
  name  : "Grid",
  writes: [V.grid],
  run: (doc: DiagramDoc) => {
    const view = split(doc).view();
    if (view !== undefined) {
      view.grid = !view.grid;
    }
  },
});

const ViewKeys = keymap("canvas.view", [
  ["=", ZoomIn],
  ["0", ZoomReset],
  ["G", ToggleGrid],
]);

const ScreenKeys = keymap("screen", [["ctrl+S", Save]]);

/** The diagram's canvas, which may be open twice, with its own view of the shapes. */
export class SplitCanvas extends CanvasEditor {
  override readonly scope: ScopeDef = { ...scope("canvas", "Canvas"), instanced: true };

  override keymaps() {
    return [...super.keymaps(), ViewKeys];
  }

  override build(ux: EditorBuilder<DiagramDoc>) {
    super.build(ux);
    const doc = split(ux.ctx);
    ux.instanceState(V.zoom, (id) => doc.views.get(id)?.zoom);
    ux.instanceState(V.grid, (id) => doc.views.get(id)?.grid);
    ux.toolbar().tool(ZoomIn).tool(ZoomReset).tool(ToggleGrid);
  }
}

/** The application's own menus, shared by every editor. */
export class MenuBar extends Editor<DiagramDoc> {
  readonly scope = scope("menubar", "Menu bar", "header");

  build(ux: EditorBuilder<DiagramDoc>) {
    ux.menu("view", "View").tool(ZoomIn).tool(ZoomReset).tool(ToggleGrid);
  }
}

/**
 * The diagram app with its canvas open twice, as instances A and B over one document, and A in
 * use. With `honest` false, every view command acts on B, the canvas opened last.
 */
export function makeSplitApp(options: { readonly honest?: boolean } = {}) {
  const doc = new SplitDoc();
  doc.honest = options.honest ?? true;
  const app = new App<DiagramDoc>(doc);
  const canvas = new SplitCanvas();
  const outline = new OutlineEditor();
  doc.changed = (term) => app.notify(term);
  doc.inUse = () => app.activeInstance;

  app
    .state(S.mode, () => doc.mode)
    .state(S.shapes, () => new Set(doc.shapes.keys()))
    .state(S.selection, () => doc.selection, { watched: true })
    .state(S.active, () => doc.active, { watched: true })
    .state(S.hasClipboard, () => doc.clipboard.length > 0);

  app.add(canvas).add(outline).add(new MenuBar()).setScreenKeymap(ScreenKeys);
  for (const id of ["A", "B"]) {
    doc.views.set(id, { zoom: "1", grid: false });
    app.openInstance(canvas, id);
    doc.lastOpened = id;
  }
  app.useInstance("A");
  return { app, doc, canvas, outline };
}
