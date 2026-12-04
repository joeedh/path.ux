import { HotKey, type ContextLike, type KeyMap } from "path.ux";

import { PaintIcons } from "../core/icon_ids";
import { ToolPaths } from "../core/toolpaths";
import { ToolModes } from "../model/toolsettings";
import { StrokeOp } from "../ops/stroke";
import { paintCtx } from "../ops/op_base";
import { registerToolMode, ToolMode, type ModeEditor, type PickTarget } from "./toolmode";

/** Paint mode: a press starts a stroke with the active brush. */
export class PaintMode extends ToolMode {
  def() {
    return { name: "paint", uiname: "Paint", icon: PaintIcons.PAINT_MODE };
  }

  buildKeymap(keymap: KeyMap) {
    keymap.add(new HotKey("[", [], ToolPaths.BRUSH_SMALLER));
    keymap.add(new HotKey("]", [], ToolPaths.BRUSH_LARGER));
  }

  onPointerDown(e: PointerEvent, editor: ModeEditor, target: PickTarget) {
    if (e.button !== 0 || target.kind !== "canvas") {
      return false;
    }

    const ctx = editor.ctx as ContextLike;
    const op = StrokeOp.fromBrush(ctx, target.x, target.y);
    op.host = editor;
    editor.runTool(op, e);
    return true;
  }

  cursor() {
    return "crosshair";
  }

  /** The brush's outline at the pointer. */
  drawOverlay(g: CanvasRenderingContext2D, editor: ModeEditor) {
    const hover = editor.hoverView;
    if (!hover) {
      return;
    }

    const radius = paintCtx(editor.ctx).tools.brush.radius * editor.zoom;

    g.beginPath();
    g.arc(hover[0], hover[1], Math.max(radius, 1), 0, Math.PI * 2);
    g.lineWidth = 1;
    g.strokeStyle = editor.getDefault("BrushOutline") as string;
    g.stroke();
    g.beginPath();
    g.arc(hover[0], hover[1], Math.max(radius, 1) + 1, 0, Math.PI * 2);
    g.strokeStyle = editor.getDefault("BrushOutlineHalo") as string;
    g.stroke();
  }
}

registerToolMode(ToolModes.PAINT, new PaintMode());
