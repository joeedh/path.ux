import { EnumProperty, ToolOp, UndoFlags, type ContextLike } from "path.ux";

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
        mode: new EnumProperty<number>(ToolModes.PAINT, ToolModes).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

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
        tool: new EnumProperty<number>(ShapeTools.SELECT, ShapeTools).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  exec(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    tools.shapeTool = this.inputs.tool.getValue();
    tools.mode = ToolModes.SHAPE;
    ctx.api.notifyChange();
  }
}
