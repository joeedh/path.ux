import { HotKey, type Container, type ContextLike } from "path.ux";

import {
  all,
  fact,
  IDLE,
  IGNORED_PRESS,
  notFact,
  REFUSAL_WRITES,
  unlessBlocked,
  type GestureTable,
} from "../core/gestures";
import { PaintIcons } from "../core/icon_ids";
import { ToolPaths } from "../core/toolpaths";
import { ToolModes } from "../model/toolsettings";
import { STROKE_ROWS, STROKING, StrokeOp, strokeRequires } from "../ops/stroke";
import { paintCtx } from "../ops/op_base";
import { PAN_ROWS } from "../ops/view_ops";
import { UNDO_STACK, terms } from "../ops/written";
import {
  registerToolMode,
  ToolMode,
  type ModeEditor,
  type PickTarget,
  type PressStart,
} from "./toolmode";

const strokePress = all(fact("pointer.button", "left"), notFact("pointer.target", "none"));

/**
 * The paint mode's machine on a canvas. A left press on the document starts a stroke, which is
 * on the undo stack from the press; `onPointerDown` below makes that choice.
 */
export const PAINT_GESTURES: GestureTable = {
  machine      : "canvas.paint",
  mode         : "PAINT",
  initial      : IDLE,
  rows: unlessBlocked([
    ...PAN_ROWS,
    {
      name   : "stroke.press",
      from   : IDLE,
      on     : "press",
      to     : STROKING,
      when   : all(strokePress, { canRun: "paint.stroke" }),
      command: "paint.stroke",
    },
    {
      name: "stroke.refused",
      from: IDLE,
      on  : "press",
      to  : IDLE,
      when: all(strokePress, { not: { canRun: "paint.stroke" } }),
      does: "refusal.show",
    },
    IGNORED_PRESS,
    ...STROKE_ROWS,
  ]),
  writes: {
    ...REFUSAL_WRITES,
    // a pan moves the view of its own canvas, and Escape puts it back
    "pan.move"      : ["canvases[n].panX", "canvases[n].panY"],
    "pan.restore"   : ["canvases[n].panX", "canvases[n].panY"],
    // a dab on an empty layer leaves it not empty, and Escape may leave it empty again
    "stroke.dab"    : ["activeLayer.isEmpty"],
    "stroke.finish" : [],
    // the stroke is on the undo stack from its press, and Escape takes it off and puts back
    // the unsaved flag its start set (F23)
    "stroke.restore": [
      "toolstack.cur",
      "toolstack.length",
      "toolstack.canUndo",
      "activeLayer.isEmpty",
      "doc.unsaved",
    ],
  },
  preconditions: {
    "paint.stroke": {
      requires: strokeRequires,
      // the stroke goes on the undo stack at its press, and may leave an empty layer not empty
      writes  : terms(UNDO_STACK, ["activeLayer.isEmpty"]),
      outside : "the pixels of the active layer",
    },
  },
};

/** Paint mode: a press starts a stroke with the active brush. */
export class PaintMode extends ToolMode {
  readonly gestures = PAINT_GESTURES;

  def() {
    return { name: "paint", uiname: "Paint", icon: PaintIcons.PAINT_MODE };
  }

  buildToolKeys() {
    return [
      new HotKey("[", [], ToolPaths.BRUSH_SMALLER),
      new HotKey("]", [], ToolPaths.BRUSH_LARGER),
    ];
  }

  onPointerDown(e: PointerEvent, editor: ModeEditor, target: PickTarget, press: PressStart) {
    if (e.button !== 0 || target.kind === "none") {
      return false;
    }

    const ctx = editor.ctx as ContextLike;
    const op = StrokeOp.fromBrush(ctx, target.x, target.y);
    op.host = editor;
    editor.runGesture(op, e, { ...press, row: "stroke.press", refused: "stroke.refused" });
    return true;
  }

  cursor() {
    return "crosshair";
  }

  /** The brush list with its commands, then the active brush's settings. */
  buildProperties(con: Container<ContextLike>) {
    con.listbox("tools.brushes");

    const row = con.row();
    row.tool(`${ToolPaths.BRUSH_NEW}|New`);
    row.tool(`${ToolPaths.BRUSH_DELETE}|Delete`);

    con.prop("tools.brush.name");
    con.prop("tools.brush.type");
    con.prop("tools.brush.radius");
    con.prop("tools.brush.spacing");
    con.prop("tools.brush.strength");
    con.prop("tools.brush.color");
    con.prop("tools.brush.falloff");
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
