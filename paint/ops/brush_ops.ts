import {
  EnumProperty,
  IntProperty,
  ToolOp,
  UndoFlags,
  type CanRunResult,
  type ContextLike,
} from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import { BrushTypes, type Brush } from "../model/brush";

import { checkAgain, paintCtx } from "./op_base";
import { ACTIVE_BRUSH } from "./written";

// a step moves the radius, and with it whether the brush is at either end
const RADIUS = ["tools.brush.radius", "brushAtLargest", "brushAtSmallest"];

/** The smallest and largest brush radius, in document pixels. */
export const MIN_RADIUS = 1;
export const MAX_RADIUS = 256;

/** The next radius one step up (`dir` 1) or down (`dir` -1): about 15 percent, and never less than 1 pixel. */
export function steppedRadius(radius: number, dir: number) {
  const next = dir > 0 ? Math.max(radius * 1.15, radius + 1) : Math.min(radius / 1.15, radius - 1);
  return Math.min(Math.max(Math.round(next), MIN_RADIUS), MAX_RADIUS);
}

/** Makes the active brush larger or smaller by a step. Tool settings are not on the undo stack. */
export class StepRadiusOp extends ToolOp<{ dir: IntProperty }, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Brush Size",
      toolpath   : "brush.step_radius",
      description: "Make the brush larger or smaller",
      undoflag   : UndoFlags.NO_UNDO,
      inputs: {
        dir: new IntProperty(1).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike, toolop?: ToolOp): CanRunResult {
    // a loaded file is repaired to hold a brush, so this guards only a model built in code
    const brush = paintCtx(ctx).tools.brush as Brush | undefined;
    if (brush === undefined) {
      return { reason: "There is no brush." };
    }
    const dir = (toolop as StepRadiusOp | undefined)?.inputs.dir.getValue() ?? 1;

    if (dir > 0 && brush.radius >= MAX_RADIUS) {
      return { reason: `The brush is at its largest size, ${MAX_RADIUS} pixels.` };
    }
    if (dir < 0 && brush.radius <= MIN_RADIUS) {
      return { reason: "The brush is at its smallest size, 1 pixel." };
    }
    return true;
  }

  static readonly availability: Record<string, Availability> = {
    "brush.step_radius(dir=1)": {
      requires: (p) => p.eq("brushAtLargest", false),
      writes  : RADIUS,
    },
    "brush.step_radius(dir=-1)": {
      requires: (p) => p.eq("brushAtSmallest", false),
      writes  : RADIUS,
    },
  };

  exec(ctx: ContextLike) {
    checkAgain(this, StepRadiusOp.canRun(ctx, this));

    const brush = paintCtx(ctx).tools.brush;
    brush.radius = steppedRadius(brush.radius, this.inputs.dir.getValue());
    ctx.api.notifyChange("tools.brush.radius");
  }
}

/** Adds a brush of a type and makes it active. Tool settings are not on the undo stack. */
export class AddBrushOp extends ToolOp<{ type: EnumProperty }, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "New Brush",
      toolpath   : "brush.add",
      description: "Add a brush and make it the active one",
      undoflag   : UndoFlags.NO_UNDO,
      inputs: {
        type: new EnumProperty(BrushTypes.DRAW, BrushTypes).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = {
    "brush.add()": { writes: ACTIVE_BRUSH },
  };

  exec(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    const type = this.inputs.type.getValue() as number;
    const name = type === BrushTypes.BLUR ? "Blur" : "Draw";
    const brush = tools.addBrush(`${name} ${tools.brushes.length + 1}`, type);

    tools.activeBrush = brush.id;
    ctx.api.notifyChange();
  }
}

/** Deletes the active brush. The last brush cannot be deleted. */
export class DeleteBrushOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Delete Brush",
      toolpath   : "brush.delete",
      description: "Delete the active brush",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return paintCtx(ctx).tools.brushes.length > 1
      ? true
      : { reason: "The last brush cannot be deleted." };
  }

  static readonly availability: Record<string, Availability> = {
    "brush.delete()": { requires: (p) => p.atLeast("tools.brushes", 2), writes: ACTIVE_BRUSH },
  };

  exec(ctx: ContextLike) {
    checkAgain(this, DeleteBrushOp.canRun(ctx));

    const tools = paintCtx(ctx).tools;
    const index = Math.max(
      0,
      tools.brushes.findIndex((b) => b.id === tools.activeBrush)
    );

    tools.brushes.splice(index, 1);
    tools.activeBrush = tools.brushes[Math.min(index, tools.brushes.length - 1)].id;
    ctx.api.notifyChange();
  }
}
