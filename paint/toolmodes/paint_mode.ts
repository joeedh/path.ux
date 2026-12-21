import { HotKey, type Container, type ContextLike } from "path.ux";

import {
  all,
  fact,
  IDLE,
  IGNORED_PRESS,
  SECOND_TOUCH_UNREADABLE,
  notFact,
  REFUSAL_WRITES,
  unlessBlocked,
  type GestureTable,
} from "../core/gestures";
import { PaintIcons } from "../core/icon_ids";
import { textOnEnter, typedOnEnter } from "../editors/typed_number";
import { ToolPaths } from "../core/toolpaths";
import { BrushTypes } from "../model/brush";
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
  contextSwatch,
  narrowInRow,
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
  unreadable   : SECOND_TOUCH_UNREADABLE,
};

/** Paint mode: a press starts a stroke with the active brush. */
export class PaintMode extends ToolMode {
  readonly gestures = PAINT_GESTURES;

  def() {
    return {
      name  : "paint",
      uiname: "Paint",
      icon  : PaintIcons.PAINT_MODE,
      help  : "Drag to paint with the active brush. Two fingers move and zoom the view.",
    };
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

  /**
   * The brush list with its commands, the active brush's settings, and the switch that makes
   * them undoable. The settings sit in their own container, which `updateProperties` builds.
   */
  buildProperties(con: Container<ContextLike>) {
    con.listbox("tools.brushes");

    const row = con.row();
    row.tool(`${ToolPaths.BRUSH_NEW}|New`);
    row.tool(`${ToolPaths.BRUSH_DELETE}|Delete`);

    const fields = con.col();
    con.prop("settings.brushUndo");
    brushPanels.set(con, { fields, built: undefined });
    this.updateProperties(con);
  }

  /**
   * Builds the brush's settings again when the active brush or the switch has changed. On a phone a
   * blur brush shows no Color, which it has no use for (U32); the desktop still shows it (O8).
   */
  updateProperties(con: Container<ContextLike>) {
    const panel = brushPanels.get(con);
    if (!panel) {
      return;
    }
    const ctx = paintCtx(con.ctx);
    const id = ctx.tools.brush.id;
    const undo = ctx.settings.brushUndo;
    const blur = ctx.tools.brush.type === BrushTypes.BLUR;
    const colored = !blur || (con.getDefault("BlurBrushColor") as boolean);
    const built = `${id}:${undo}:${colored}`;
    if (built !== panel.built) {
      panel.built = built;
      buildBrushFields(panel.fields, id, undo, colored);
    }
  }

  /** The active brush's Radius, Strength and colour, the settings a stroke is made with. */
  buildContextRow(row: Container<ContextLike>) {
    contextRows.set(row, { built: undefined });
    this.updateContextRow(row);
  }

  /** Builds the row again for a new active brush, a new type or a change of "Undo brush changes". */
  updateContextRow(row: Container<ContextLike>) {
    const state = contextRows.get(row);
    if (!state) {
      return;
    }
    const ctx = paintCtx(row.ctx);
    const id = ctx.tools.brush.id;
    const undo = ctx.settings.brushUndo;
    const colored = ctx.tools.brush.type !== BrushTypes.BLUR;
    const built = `${id}:${undo}:${colored}`;
    if (built === state.built) {
      return;
    }
    state.built = built;
    row.clear();
    row.setUndo(undo);
    // the two sliders share the row and shrink to fit it
    for (const field of ["radius", "strength"]) {
      narrowInRow(brushField(row, id, field));
    }
    if (colored) {
      contextSwatch(row, brushPath(id, "color"));
    }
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

/** Each Tool tab's container of brush settings, and the brush and switch it was built for. */
const brushPanels = new WeakMap<
  Container<ContextLike>,
  { fields: Container<ContextLike>; built: string | undefined }
>();

/** Each context row and the brush and switch it was built for. */
const contextRows = new WeakMap<Container<ContextLike>, { built: string | undefined }>();

/** The path of a setting of the brush `id`. */
export function brushPath(id: number, field: string) {
  return `tools.brushes[${id}].${field}`;
}

/**
 * Builds the settings of the brush `id`, bound by its id so that an undo lands on that brush.
 * `undo` is the switch: the widgets read it when built, so the fields are built again when it
 * changes. A typed value is written at Enter or blur, and each commit is its own step. `colored`
 * says whether Color is among them.
 */
function buildBrushFields(
  fields: Container<ContextLike>,
  id: number,
  undo: boolean,
  colored: boolean
) {
  fields.clear();
  fields.setUndo(undo);

  // a press on the type list breaks the undo run itself (ui_button.ts), so two picks are two steps
  for (const field of ["name", "type", "radius", "spacing", "strength", "color", "falloff"]) {
    if (field !== "color" || colored) {
      brushField(fields, id, field);
    }
  }
}

const TYPED = new Set(["radius", "spacing", "strength"]);

/**
 * Adds the widget for the brush `id`'s `field` to `con`, bound by the id. A typed name or number
 * is written at Enter or blur, so each commit is its own step. Undo comes from `con`.
 */
export function brushField(con: Container<ContextLike>, id: number, field: string) {
  const widget = con.prop(brushPath(id, field));
  if (field === "name") {
    textOnEnter(widget);
    const height = widget.getDefault("FieldHeight") as number;
    if (height > 0) {
      widget.style.height = `${height}px`;
    }
  } else if (TYPED.has(field)) {
    typedOnEnter(widget);
  }
  return widget;
}

registerToolMode(ToolModes.PAINT, new PaintMode());
