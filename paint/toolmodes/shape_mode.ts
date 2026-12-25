import { HotKey, PackFlags, type Container, type ContextLike, type KeyMap } from "path.ux";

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
  type Guard,
} from "../core/gestures";
import { PaintIcons } from "../core/icon_ids";
import { ToolPaths } from "../core/toolpaths";
import { setButtonText } from "../editors/button_text";
import { typedOnEnter } from "../editors/typed_number";
import { ShapeTypes } from "../model/shape";
import { ShapeTools, ToolModes } from "../model/toolsettings";
import { paintCtx } from "../ops/op_base";
import { editableVectorLayer } from "../ops/shape_common";
import { CORNER_ROWS, CORNERING, CornerDragHandler, CornerDragOp } from "../ops/shape_corner";
import {
  BOX_ROWS,
  BOXING,
  BoxSelectHandler,
  BoxSelectOp,
  CREATE_ROWS,
  CREATING,
  CreateShapeHandler,
  CreateShapeOp,
  PICK_ROWS,
  PICKING,
  PickDragHandler,
  PickDragOp,
} from "../ops/shape_gestures";
import { PAN_ROWS } from "../ops/view_ops";
import { ACTIVE_LAYER, SELECTION, SHAPES, UNDO_STACK, terms } from "../ops/written";
import { drawShapeOverlay } from "../render/shape_render";
import {
  registerToolMode,
  ToolMode,
  type ModeEditor,
  type PickTarget,
  type PressStart,
  contextSwatch,
  narrowInRow,
} from "./toolmode";

/** The fields of the active shape the Tool tab shows, in order. */
const SHAPE_FIELDS = [
  "x1",
  "y1",
  "x2",
  "y2",
  "useFill",
  "fill",
  "useStroke",
  "stroke",
  "strokeWidth",
];

// bound by id, so an undo lands on the shape that was edited whatever is active then
function shapePath(id: number, field: string) {
  return `doc.shapes[${id}].${field}`;
}

type ShapePanel = {
  hint: HTMLElement;
  shape?: { frame: HTMLElement & { headerLabel: string }; fields: [Element, string][] };
  // the shape the panel shows, or -1 for none
  id: number | undefined;
};

// each Tool tab's shape panel; one mode serves every Properties editor
const shapePanels = new WeakMap<Container<ContextLike>, ShapePanel>();

/** The shape each drawing tool makes. */
const TOOL_SHAPES: Record<number, number> = {
  [ShapeTools.RECT]   : ShapeTypes.RECT,
  [ShapeTools.ELLIPSE]: ShapeTypes.ELLIPSE,
  [ShapeTools.LINE]   : ShapeTypes.LINE,
};

const left = fact("pointer.button", "left");

/** The terms the active layer's refusal reads (shape_common.ts layerRefusal). */
const LAYER_READS = [
  "doc.activeLayer",
  "activeLayer.isVector",
  "activeLayer.visible",
  "activeLayer.locked",
];
/** What a command writes that names shapes by id: their layer becomes active, and they selected. */
const NAMED_SELECTED = terms(["doc.activeLayer"], ACTIVE_LAYER, SELECTION);
/** The same, for a command that is an undo step. */
const NAMED_LAYER = terms(NAMED_SELECTED, UNDO_STACK);
const drawing: Guard = { term: "tools.shapeTool", oneOf: ["RECT", "ELLIPSE", "LINE"] };

/** A press row that starts `op` into `to` when its `canRun` holds, and its refused twin. */
function pressRows(gesture: string, op: string, to: string, when: Guard) {
  return [
    {
      name: `${gesture}.press`,
      from: IDLE,
      on  : "press" as const,
      to,
      when: all(when, { canRun: op }),
    },
    {
      name: `${gesture}.refused`,
      from: IDLE,
      on  : "press" as const,
      to  : IDLE,
      when: all(when, { not: { canRun: op } }),
      does: "refusal.show",
    },
  ];
}

/**
 * The shape mode's machine on a canvas, in the order `onPointerDown` below decides a press: a
 * drawing tool drags out a shape, and the select tool drags a corner, picks a shape or drags a
 * box. Each gesture changes nothing until its release, which runs a separate command.
 */
export const SHAPE_GESTURES: GestureTable = {
  machine      : "canvas.shape",
  mode         : "SHAPE",
  initial      : IDLE,
  rows: unlessBlocked([
    ...PAN_ROWS,
    ...pressRows(
      "create",
      "shape.create",
      CREATING,
      all(left, notFact("pointer.target", "none"), drawing)
    ),
    // a shape the pick finds is on a visible, unlocked vector layer, which is all canRun asks
    {
      name: "pick.press",
      from: IDLE,
      on  : "press",
      to  : PICKING,
      when: all(left, fact("pointer.target", "shape")),
    },
    // a corner the pick finds is on such a layer too
    {
      name: "corner.press",
      from: IDLE,
      on  : "press",
      to  : CORNERING,
      when: all(left, fact("pointer.target", "corner")),
    },
    ...pressRows("box", "shape.box_select", BOXING, all(left, fact("pointer.target", "canvas"))),
    IGNORED_PRESS,
    ...CREATE_ROWS,
    ...PICK_ROWS,
    ...CORNER_ROWS,
    ...BOX_ROWS,
  ]),
  writes: {
    ...REFUSAL_WRITES,
    // a pan moves the view of its own canvas, and Escape puts it back
    "pan.move"      : ["canvases[n].panX", "canvases[n].panY"],
    "pan.restore"   : ["canvases[n].panX", "canvases[n].panY"],
    "create.preview": [],
    "pick.preview"  : [],
    "corner.preview": [],
    "box.preview"   : [],
  },
  preconditions: {
    "shape.create"    : { requires: editableVectorLayer },
    "shape.box_select": { requires: editableVectorLayer },
    "shape.add"       : { requires: editableVectorLayer, writes: terms(SHAPES, UNDO_STACK) },
    // asked with no ids, as the model asks them, the two answer needsVectorLayer and needsSelection
    // each makes the layer of the shapes it names active
    "shape.select": {
      opaque: "its ids are the picked shape or the shapes the box touched",
      reads : LAYER_READS,
      writes: NAMED_SELECTED,
    },
    "shape.translate": {
      opaque:
        "its ids are the picked shape, the selection it is in, or the shape of the pressed corner",
      reads  : [...LAYER_READS, "doc.selection"],
      writes : NAMED_LAYER,
      outside: "the shapes' corners, which no term holds",
    },
  },
  unreadable   : SECOND_TOUCH_UNREADABLE,
};

/**
 * Shape mode. With the select tool a press on a corner of the active shape drags that corner, a
 * press on a shape selects or moves it and a press on empty canvas drags a selection box; with a
 * drawing tool a press drags out a new shape.
 */
export class ShapeMode extends ToolMode {
  readonly gestures = SHAPE_GESTURES;

  def() {
    return {
      name  : "shape",
      uiname: "Shape",
      icon  : PaintIcons.SHAPE_MODE,
      help:
        "Drag to draw the shape on the tool tile. With Select, tap a shape to pick it, drag it to " +
        "move it, or drag one of its two square corners to resize it. Two fingers move and zoom " +
        "the view.",
    };
  }

  buildToolKeys() {
    return [
      new HotKey("S", [], ToolPaths.TOOL_SELECT),
      new HotKey("R", [], ToolPaths.TOOL_RECT),
      new HotKey("E", [], ToolPaths.TOOL_ELLIPSE),
      new HotKey("L", [], ToolPaths.TOOL_LINE),
    ];
  }

  buildKeymap(keymap: KeyMap) {
    keymap.add(new HotKey("A", ["ctrl"], ToolPaths.SHAPE_SELECT_ALL));
    keymap.add(new HotKey("A", ["alt"], ToolPaths.SHAPE_SELECT_NONE));
    keymap.add(new HotKey("Delete", [], ToolPaths.SHAPE_DELETE));
    keymap.add(new HotKey("D", ["ctrl"], ToolPaths.SHAPE_DUPLICATE));
    keymap.add(new HotKey("C", ["ctrl"], ToolPaths.SHAPE_COPY));
    keymap.add(new HotKey("X", ["ctrl"], ToolPaths.SHAPE_CUT));
    keymap.add(new HotKey("V", ["ctrl"], ToolPaths.SHAPE_PASTE));
    keymap.add(new HotKey("Left", [], ToolPaths.SHAPE_LEFT));
    keymap.add(new HotKey("Right", [], ToolPaths.SHAPE_RIGHT));
    keymap.add(new HotKey("Up", [], ToolPaths.SHAPE_UP));
    keymap.add(new HotKey("Down", [], ToolPaths.SHAPE_DOWN));
  }

  onPointerDown(e: PointerEvent, editor: ModeEditor, target: PickTarget, press: PressStart) {
    if (e.button !== 0 || target.kind === "none") {
      return false;
    }

    const tool = paintCtx(editor.ctx).tools.shapeTool;
    const type = TOOL_SHAPES[tool];

    const { x, y } = target;
    if (type !== undefined) {
      const row = { ...press, row: "create.press", refused: "create.refused" };
      editor.runGesture(new CreateShapeOp(), e, row, new CreateShapeHandler(editor, e, x, y, type));
    } else if (target.kind === "corner") {
      const row = { ...press, row: "corner.press" };
      const handler = new CornerDragHandler(editor, e, x, y, target);
      editor.runGesture(CornerDragOp.of(target.id), e, row, handler);
    } else if (target.kind === "shape") {
      const row = { ...press, row: "pick.press" };
      editor.runGesture(PickDragOp.of(target.id), e, row, new PickDragHandler(editor, e, x, y));
    } else {
      const row = { ...press, row: "box.press", refused: "box.refused" };
      editor.runGesture(new BoxSelectOp(), e, row, new BoxSelectHandler(editor, e, x, y));
    }
    return true;
  }

  cursor(editor: ModeEditor, target: PickTarget) {
    const { doc, tools } = paintCtx(editor.ctx);
    if (tools.shapeTool !== ShapeTools.SELECT) {
      return "crosshair";
    }
    const cornered = target.kind === "corner" ? doc.getShape(target.id) : undefined;
    if (cornered) {
      // the arrow runs along the diagonal between the two corners
      const { x1, y1, x2, y2 } = cornered;
      return (x2 - x1) * (y2 - y1) >= 0 ? "nwse-resize" : "nesw-resize";
    }
    return target.kind === "shape" ? "move" : "default";
  }

  /** The selection, its active shape's corners, and a gesture's preview. */
  drawOverlay(g: CanvasRenderingContext2D, editor: ModeEditor) {
    const { doc, tools } = paintCtx(editor.ctx);
    const selected = doc.selectedShapes;

    drawShapeOverlay(
      g,
      editor.viewTransform,
      g.getTransform().a,
      selected,
      doc.getShape(doc.activeShape),
      editor.shapePreview,
      tools,
      {
        outline     : editor.getDefault("SelectionOutline") as string,
        halo        : editor.getDefault("SelectionHalo") as string,
        boxFill     : editor.getDefault("BoxSelectFill") as string,
        boxEdge     : editor.getDefault("BoxSelectEdge") as string,
        handleSize  : editor.getDefault("HandleSize") as number,
        selectionGap: editor.getDefault("SelectionGap") as number,
        haloWidth   : editor.getDefault("OutlineHaloWidth") as number,
        outlineWidth: editor.getDefault("OutlineWidth") as number,
        dash: [editor.getDefault("DashLength") as number, editor.getDefault("DashGap") as number],
      }
    );
  }

  buildHeader(row: Container<ContextLike>) {
    row.prop("tools.shapeTool", PackFlags.USE_ICONS);
  }

  /**
   * The defaults for a new shape, then the active shape's numbers and style. The shape's
   * panel is built for the first active shape, so its labels come from a real one, and
   * `updateProperties` then points it at each new active shape.
   */
  buildProperties(con: Container<ContextLike>) {
    newShapeFields(settingsPanel(con, "New Shape"));

    const hint = con.label("Select a shape to edit it here.");
    shapePanels.set(con, { hint, id: undefined });
    this.updateProperties(con);
  }

  /** With nothing selected, the defaults a new shape is drawn with. */
  buildContextRow(row: Container<ContextLike>) {
    newShapeFields(row, true);
  }

  updateProperties(con: Container<ContextLike>) {
    const state = shapePanels.get(con);
    if (!state) {
      return;
    }

    const doc = paintCtx(con.ctx).doc;
    const shape = doc.getShape(doc.activeShape);
    const id = shape?.id ?? -1;
    if (id === state.id) {
      return;
    }
    state.id = id;
    state.hint.style.display = shape ? "none" : "";

    if (shape && !state.shape) {
      state.shape = buildShapePanel(con, shape.id);
    }
    const panel = state.shape;
    if (!panel) {
      return;
    }

    panel.frame.style.display = shape ? "" : "none";
    if (shape) {
      panel.frame.headerLabel = `${shape.typeName} ${shape.id}`;
      for (const [widget, field] of panel.fields) {
        widget.setAttribute("datapath", shapePath(shape.id, field));
      }
    }
  }
}

// the shape's number fields, whose typed value is one step (F18)
const NUMBER_FIELDS = new Set(["x1", "y1", "x2", "y2", "strokeWidth"]);

/** A panel whose title folds it from anywhere in its row, where the theme gives the title a height. */
function settingsPanel(con: Container<ContextLike>, title: string) {
  const panel = con.panel(title);
  const frame = panel.panelFrame;
  const height = frame.getDefault("TitlePressHeight") as number | undefined;
  if (height) {
    // the label takes the press, so it spans the row and lies over the triangle to its left
    const icon = 24;
    const { style } = frame.__label;
    style.boxSizing = "border-box";
    style.display = "flex";
    style.alignItems = "center";
    style.height = `${height}px`;
    style.flexGrow = "1";
    style.marginLeft = `${-icon}px`;
    style.paddingLeft = `${icon}px`;
    style.position = "relative";
  }
  return panel;
}

/** The active shape's panel, its widgets first bound to the shape `id`. */
function buildShapePanel(con: Container<ContextLike>, id: number): ShapePanel["shape"] {
  const panel = settingsPanel(con, "Shape");
  const fields: [Element, string][] = [];
  for (const field of SHAPE_FIELDS) {
    const widget = panel.prop(shapePath(id, field));
    if (NUMBER_FIELDS.has(field)) {
      typedOnEnter(widget);
    }
    fields.push([widget, field]);
  }

  const order = panel.row();
  setButtonText(
    order.tool(`${ToolPaths.SHAPE_RAISE}|Raise`),
    "Raise the selected shapes one place"
  );
  setButtonText(
    order.tool(`${ToolPaths.SHAPE_LOWER}|Lower`),
    "Lower the selected shapes one place"
  );
  return { frame: panel.panelFrame, fields };
}

registerToolMode(ToolModes.SHAPE, new ShapeMode());

/**
 * Adds the defaults for a new shape to `con`: fill and stroke, each with its switch, and width.
 * `compact` is the phone's context row, where each colour is a bare swatch after its switch.
 */
export function newShapeFields(con: Container<ContextLike>, compact = false) {
  for (const [use, color] of [
    ["tools.useFill", "tools.fill"],
    ["tools.useStroke", "tools.stroke"],
  ]) {
    con.prop(use);
    if (compact) {
      contextSwatch(con, color);
    } else {
      con.prop(color);
    }
  }
  const width = con.prop("tools.strokeWidth");
  typedOnEnter(width);
  if (compact) {
    narrowInRow(width);
  }
}
