import { EnumProperty, ToolOp, UndoFlags, type ContextLike } from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import { ShapeTools, ToolModes } from "../model/toolsettings";
import { paintCtx } from "./op_base";

/** Changes the tool mode. Not on the undo stack. */
export class SetToolModeOp extends ToolOp<{ mode: EnumProperty<number> }, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Set Tool Mode",
      toolpath   : "toolmode.set",
      description: "Change the tool mode",
      undoflag   : UndoFlags.NO_UNDO,
      inputs: {
        mode: new EnumProperty<number>(ToolModes.PAINT, { enum: ToolModes }).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = {
    "toolmode.set(mode='PAINT')": { writes: ["tools.mode"] },
    "toolmode.set(mode='SHAPE')": { writes: ["tools.mode"] },
  };

  exec(ctx: ContextLike) {
    paintCtx(ctx).tools.mode = this.inputs.mode.getValue();
    ctx.api.notifyChange();
  }
}

/** Changes the shape tool, and turns shape mode on. Not on the undo stack. */
export class SetShapeToolOp extends ToolOp<{ tool: EnumProperty<number> }, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Set Shape Tool",
      toolpath   : "toolmode.set_shape_tool",
      description: "Change the shape tool",
      undoflag   : UndoFlags.NO_UNDO,
      inputs: {
        tool: new EnumProperty<number>(ShapeTools.SELECT, { enum: ShapeTools }).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = Object.fromEntries(
    ["SELECT", "RECT", "ELLIPSE", "LINE"].map((tool) => [
      `toolmode.set_shape_tool(tool='${tool}')`,
      { writes: ["tools.shapeTool", "tools.mode"] },
    ])
  );

  exec(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    tools.shapeTool = this.inputs.tool.getValue();
    tools.mode = ToolModes.SHAPE;
    ctx.api.notifyChange();
  }
}
