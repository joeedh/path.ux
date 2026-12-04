import {
  simple,
  PackFlags,
  UIBase,
  type Container,
  type DataAPI,
  type DataStruct,
  type IContextBase,
  type Label,
} from "path.ux";

import type { CanvasView } from "./canvas_view";
import "./canvas_view";
import { ToolPaths } from "../../core/toolpaths";

/**
 * The canvas editor: a header with undo, redo and the tool mode, the view, and a status
 * line. Each instance keeps its own view of the document.
 */
export class CanvasEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.CanvasEditor {
}
`;

  view: CanvasView<CTX> | undefined;
  status: Label<CTX> | undefined;

  static define() {
    return {
      tagname    : "paint-canvas-editor-x",
      areaname   : "paint_canvas",
      uiname     : "Canvas",
      description: "The picture, where you paint and draw shapes",
      icon       : -1,
      style      : "paintcanvas",
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    return st;
  }

  makeHeader(container: Container<CTX>, addNoteArea = true) {
    const row = super.makeHeader(container, addNoteArea);

    row.tool(ToolPaths.UNDO, PackFlags.USE_ICONS);
    row.tool(ToolPaths.REDO, PackFlags.USE_ICONS);
    row.prop("tools.mode", PackFlags.USE_ICONS);

    return row;
  }

  init() {
    super.init();

    const container = this.container;
    container.style.height = "100%";
    container.style.display = "flex";
    container.style.flexDirection = "column";

    this.view = UIBase.createElement("paint-canvas-view-x") as CanvasView<CTX>;
    container.add(this.view);

    const statusRow = container.row();
    statusRow.noMarginsOrPadding();
    statusRow.setCSSAfter(() => (statusRow.background = this.getDefault("StatusBG") as string));
    statusRow.style.padding = `${this.getDefault("StatusPadding") as number}px`;
    this.status = statusRow.label("");
  }

  update() {
    super.update();

    if (this.view && this.status) {
      const text = `${Math.round(this.view.zoom * 100)}%`;
      if (this.status.text !== text) {
        this.status.text = text;
      }
    }
  }

  copy() {
    return UIBase.createElement(CanvasEditor.define().tagname) as CanvasEditor<CTX>;
  }
}

simple.Editor.register(CanvasEditor);
