import { simple, ToolStack, type DataAPI, type DataStruct } from "path.ux";

import { PaintDocument } from "../model/document";
import { ToolSettings } from "../model/toolsettings";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { LayersEditor } from "../editors/layers/layers_editor";
import type { PaintAppState } from "./appstate";

/**
 * The app's context class. The simple framework wraps it and adds `screen`, `api`,
 * `toolstack`, `state` and the message functions.
 */
export class PaintContext {
  declare readonly state: PaintAppState;

  /** The document being edited. */
  get doc(): PaintDocument {
    return this.state.doc;
  }

  /** The tool mode, the brushes and the shape tool. */
  get tools(): ToolSettings {
    return this.state.tools;
  }

  /** The canvas editor the library counts as current, if there is one. */
  get canvas(): CanvasEditor | undefined {
    return simple.Editor.findEditor(CanvasEditor);
  }

  /** The reason the last refused command gave, as each canvas's status line shows it. */
  get lastRefusal(): string {
    return this.state.lastRefusal;
  }

  /** Every canvas editor on the screen that is not closed, in screen order. */
  get canvases(): CanvasEditor[] {
    return editorsOf(this.state, CanvasEditor);
  }

  /** Every Layers editor on the screen that is not closed, in screen order. */
  get layersEditors(): LayersEditor[] {
    return editorsOf(this.state, LayersEditor);
  }

  static defineAPI(api: DataAPI, st: DataStruct): DataStruct {
    st.struct("doc", "doc", "Document", api.mapStruct(PaintDocument, true));
    st.struct("tools", "tools", "Tools", api.mapStruct(ToolSettings, true));
    st.struct("canvas", "canvas", "Canvas", api.mapStruct(CanvasEditor, true));

    st.string("lastRefusal", "lastRefusal", "Last Refusal").readOnly().noUndo();

    // cur is the index of the last step done, and -1 when there is none
    const toolstack = api.mapStruct(ToolStack, true);
    toolstack.int("cur", "cur", "Undo Position").readOnly().noUndo();
    toolstack.int("length", "length", "Undo Steps").readOnly().noUndo();
    st.struct("toolstack", "toolstack", "Undo History", toolstack);

    // each editor by its area id, which lasts as long as the editor does (canvases[3].zoom)
    editorList(st, "canvases", api.mapStruct(CanvasEditor, true), (ctx) => ctx.canvases, {
      active: (ctx) => ctx.canvas,
    });
    editorList(st, "layersEditors", api.mapStruct(LayersEditor, true), (ctx) => ctx.layersEditors);

    return st;
  }
}

/** The editors of class `cls` in every screen area, skipping closed ones. */
function editorsOf<T extends simple.Editor>(state: PaintAppState, cls: abstract new () => T): T[] {
  const found: T[] = [];
  for (const sarea of state.screen?.sareas ?? []) {
    for (const editor of sarea.editors) {
      if (editor instanceof cls && !editor.closed && !editor.dead) {
        found.push(editor);
      }
    }
  }
  return found;
}

/** A read-only list on the context of every editor of one class, keyed by its area id. */
function editorList<T extends simple.Editor>(
  st: DataStruct,
  apiname: string,
  struct: DataStruct,
  all: (ctx: PaintContext) => T[],
  opts: { active?: (ctx: PaintContext) => T | undefined } = {}
) {
  st.list<PaintContext, number, T | undefined>("", apiname, {
    getStruct() {
      return struct;
    },
    get(_api: DataAPI, ctx: PaintContext, key: number) {
      return all(ctx).find((editor) => editor._area_id === key);
    },
    getKey(_api: DataAPI, _ctx: PaintContext, editor: T | undefined) {
      return editor?._area_id;
    },
    getActive(_api: DataAPI, ctx: PaintContext) {
      return opts.active?.(ctx);
    },
    getIter(_api: DataAPI, ctx: PaintContext) {
      return all(ctx);
    },
    getLength(_api: DataAPI, ctx: PaintContext) {
      return all(ctx).length;
    },
  });
}
