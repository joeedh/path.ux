import { simple, type DataAPI, type DataStruct } from "path.ux";

import { PaintDocument } from "../model/document";
import { ToolSettings } from "../model/toolsettings";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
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
    const cls = CanvasEditor as unknown as Parameters<typeof simple.Editor.findEditor>[0];
    return simple.Editor.findEditor(cls) as CanvasEditor | undefined;
  }

  static defineAPI(api: DataAPI, st: DataStruct): DataStruct {
    st.struct("doc", "doc", "Document", api.mapStruct(PaintDocument, true));
    st.struct("tools", "tools", "Tools", api.mapStruct(ToolSettings, true));
    st.struct("canvas", "canvas", "Canvas", api.mapStruct(CanvasEditor, true));
    return st;
  }
}
