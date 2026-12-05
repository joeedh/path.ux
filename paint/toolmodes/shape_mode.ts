import { HotKey, PackFlags, type Container, type ContextLike, type KeyMap } from "path.ux";

import { PaintIcons } from "../core/icon_ids";
import { ToolPaths } from "../core/toolpaths";
import { ShapeTypes } from "../model/shape";
import { ShapeTools, ToolModes } from "../model/toolsettings";
import { paintCtx } from "../ops/op_base";
import { BoxSelectOp, CreateShapeOp, PickDragOp } from "../ops/shape_gestures";
import { drawShapeOverlay } from "../render/shape_render";
import { registerToolMode, ToolMode, type ModeEditor, type PickTarget } from "./toolmode";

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

/**
 * Shape mode. With the select tool a press on a shape selects or moves it and a press on
 * empty canvas drags a selection box; with a drawing tool a press drags out a new shape.
 */
export class ShapeMode extends ToolMode {
  def() {
    return { name: "shape", uiname: "Shape", icon: PaintIcons.SHAPE_MODE };
  }

  buildKeymap(keymap: KeyMap) {
    keymap.add(new HotKey("S", [], ToolPaths.TOOL_SELECT));
    keymap.add(new HotKey("R", [], ToolPaths.TOOL_RECT));
    keymap.add(new HotKey("E", [], ToolPaths.TOOL_ELLIPSE));
    keymap.add(new HotKey("L", [], ToolPaths.TOOL_LINE));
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

  onPointerDown(e: PointerEvent, editor: ModeEditor, target: PickTarget) {
    if (e.button !== 0 || target.kind === "none") {
      return false;
    }

    const tool = paintCtx(editor.ctx).tools.shapeTool;
    const type = TOOL_SHAPES[tool];

    if (type !== undefined) {
      editor.runTool(CreateShapeOp.fromPress(editor, e, type, target.x, target.y), e);
    } else if (target.kind === "shape") {
      editor.runTool(PickDragOp.fromPress(editor, e, target.id, target.x, target.y), e);
    } else {
      editor.runTool(BoxSelectOp.fromPress(editor, e, target.x, target.y), e);
    }
    return true;
  }

  cursor(editor: ModeEditor, target: PickTarget) {
    const tool = paintCtx(editor.ctx).tools.shapeTool;
    if (tool !== ShapeTools.SELECT) {
      return "crosshair";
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
    const defaults = con.panel("New Shape");
    defaults.prop("tools.useFill");
    defaults.prop("tools.fill");
    defaults.prop("tools.useStroke");
    defaults.prop("tools.stroke");
    defaults.prop("tools.strokeWidth");

    const hint = con.label("Select a shape to edit it here.");
    shapePanels.set(con, { hint, id: undefined });
    this.updateProperties(con);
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

/** The active shape's panel, its widgets first bound to the shape `id`. */
function buildShapePanel(con: Container<ContextLike>, id: number): ShapePanel["shape"] {
  const panel = con.panel("Shape");
  const fields: [Element, string][] = [];
  for (const field of SHAPE_FIELDS) {
    fields.push([panel.prop(shapePath(id, field)), field]);
  }

  const order = panel.row();
  order.tool(`${ToolPaths.SHAPE_RAISE}|Raise`);
  order.tool(`${ToolPaths.SHAPE_LOWER}|Lower`);
  return { frame: panel.panelFrame, fields };
}

registerToolMode(ToolModes.SHAPE, new ShapeMode());
