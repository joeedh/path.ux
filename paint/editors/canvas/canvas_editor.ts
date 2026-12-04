import { simple, type IContextBase } from "path.ux";

/** The canvas editor. Until milestone 1 it shows an empty header. */
export class CanvasEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.CanvasEditor {
}
`;

  static define() {
    return {
      tagname : "paint-canvas-editor-x",
      areaname: "paint_canvas",
      uiname  : "Canvas",
      icon    : -1,
    };
  }

  copy() {
    return simple.Editor.createElement(CanvasEditor.define().tagname) as CanvasEditor<CTX>;
  }
}

simple.Editor.register(CanvasEditor);
