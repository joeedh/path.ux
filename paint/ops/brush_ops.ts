import { IntProperty, ToolOp, UndoFlags, type CanRunResult, type ContextLike } from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import { Brush, BrushTypes } from "../model/brush";

import { checkAgain, paintCtx } from "./op_base";
import { ACTIVE_BRUSH, UNDO_STACK, terms } from "./written";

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

/**
 * Makes the active brush larger or smaller by a step. It is an undo step when the user's switch
 * "Undo brush changes" is on, and none when it is off (F19). An undo or a redo acts on the brush
 * the first run stepped, whichever brush is active then, since choosing a brush is no step.
 */
export class StepRadiusOp extends ToolOp<{ dir: IntProperty }, {}, ContextLike> {
  // the brush the first run stepped, and its radius before each run
  brushId: number | undefined;
  private radiusBefore = 0;

  static tooldef() {
    return {
      uiname     : "Brush Size",
      toolpath   : "brush.step_radius",
      description: "Make the brush larger or smaller",
      inputs: {
        dir: new IntProperty(1).ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  /** The brush a run acts on: the one the first run stepped, or else the active brush. */
  static target(ctx: ContextLike, toolop?: ToolOp): Brush | undefined {
    const tools = paintCtx(ctx).tools;
    const id = (toolop as StepRadiusOp | undefined)?.brushId;
    return id === undefined ? (tools.brush as Brush | undefined) : tools.getBrush(id);
  }

  static canRun(ctx: ContextLike, toolop?: ToolOp): CanRunResult {
    // a loaded file is repaired to hold a brush, so this guards only a model built in code
    const brush = StepRadiusOp.target(ctx, toolop);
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

  // `writes` means "may change", and a step moves the undo stack when the switch is on
  static readonly availability: Record<string, Availability> = {
    "brush.step_radius(dir=1)": {
      requires: (p) => p.eq("brushAtLargest", false),
      writes  : terms(RADIUS, UNDO_STACK),
    },
    "brush.step_radius(dir=-1)": {
      requires: (p) => p.eq("brushAtSmallest", false),
      writes  : terms(RADIUS, UNDO_STACK),
    },
  };

  /**
   * Sets the instance's undo flag from the switch. The toolstack calls this on every route,
   * just before it reads the flag (toolstack.ts:494-499), and `static invoke` it does not.
   */
  historyPreflight(ctx: ContextLike, action: "exec" | "fold" | "undo" | "redo" | "rerun") {
    if (action === "exec") {
      this.undoflag = paintCtx(ctx).settings.brushUndo ? 0 : UndoFlags.NO_UNDO;
    }
    return undefined;
  }

  undoPre(ctx: ContextLike) {
    const brush = StepRadiusOp.target(ctx, this);
    this.brushId ??= brush?.id;
    this.radiusBefore = brush?.radius ?? 0;
  }

  calcUndoMem() {
    return 32;
  }

  undo(ctx: ContextLike) {
    const brush =
      this.brushId === undefined ? undefined : paintCtx(ctx).tools.getBrush(this.brushId);
    if (brush) {
      brush.radius = this.radiusBefore;
      notifyRadius(ctx, brush.id);
    }
  }

  exec(ctx: ContextLike) {
    checkAgain(this, StepRadiusOp.canRun(ctx, this));

    const brush = StepRadiusOp.target(ctx, this)!;
    brush.radius = steppedRadius(brush.radius, this.inputs.dir.getValue());
    notifyRadius(ctx, brush.id);
  }
}

/** Tells the watchers of a brush's radius, by both the paths a widget can bind it through. */
function notifyRadius(ctx: ContextLike, id: number) {
  ctx.api.notifyChange("tools.brush.radius");
  ctx.api.notifyChange(`tools.brushes[${id}].radius`);
}

/** What a brush op began with, which its undo puts back. */
type BrushesBefore = { activeBrush: number; idgen: number };

function brushesBefore(ctx: ContextLike): BrushesBefore {
  const { activeBrush, idgen } = paintCtx(ctx).tools;
  return { activeBrush, idgen };
}

/** A copy of `brush`, id included, which no list holds. */
function copyBrush(brush: Brush) {
  const copy = new Brush();
  brush.copyTo(copy);
  copy.id = brush.id;
  return copy;
}

/** The bytes a kept brush takes: its fields, its name and its falloff curve. */
function brushMem(brush: Brush) {
  return 128 + brush.name.length * 2 + JSON.stringify(brush.falloff.toJSON()).length * 2;
}

/**
 * Adds a copy of the active brush's settings as a new brush and makes it active (F21). Its undo
 * removes it and gives back the id; its redo puts back the brush the undo removed.
 */
export class AddBrushOp extends ToolOp<{}, {}, ContextLike> {
  private _before: BrushesBefore | undefined;
  // the id the first run made
  private _id = -1;
  // a copy of the brush the undo removed, with what the user set on it, and its place
  private _kept: { brush: Brush; index: number } | undefined;

  static tooldef() {
    return {
      uiname     : "New Brush",
      toolpath   : "brush.add",
      description: "Add a brush and make it the active one",
      inputs     : {},
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = {
    "brush.add()": { writes: terms(ACTIVE_BRUSH, UNDO_STACK) },
  };

  undoPre(ctx: ContextLike) {
    // what the add first began with; a redo reads nothing from the state it finds
    this._before ??= brushesBefore(ctx);
  }

  calcUndoMem() {
    return 32 + (this._kept ? brushMem(this._kept.brush) : 0);
  }

  exec(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    const from = tools.brush;
    const name = `${from.type === BrushTypes.BLUR ? "Blur" : "Draw"} ${tools.brushes.length + 1}`;
    const brush = tools.addBrush(name, from.type);
    // type, radius, spacing, strength, color and falloff; the name stays the new one
    from.copyTo(brush);
    brush.name = name;
    this._id = brush.id;

    tools.activeBrush = brush.id;
    ctx.api.notifyChange();
  }

  undo(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    const index = tools.brushes.findIndex((brush) => brush.id === this._id);
    if (index >= 0) {
      this._kept = { brush: copyBrush(tools.brushes[index]), index };
      tools.brushes.splice(index, 1);
    }
    if (this._before) {
      tools.activeBrush = this._before.activeBrush;
      tools.idgen = this._before.idgen;
    }
    ctx.api.notifyChange();
  }

  redo(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    const kept = this._kept;
    if (!kept) {
      return;
    }
    tools.brushes.splice(Math.min(kept.index, tools.brushes.length), 0, copyBrush(kept.brush));
    tools.idgen = Math.max(tools.idgen, this._id + 1);
    tools.activeBrush = this._id;
    this._kept = undefined;
    ctx.api.notifyChange();
  }
}

/**
 * Deletes the active brush. The last brush cannot be deleted. Its undo puts the brush back, and
 * its redo deletes that brush again, whichever is active then.
 */
export class DeleteBrushOp extends ToolOp<{}, {}, ContextLike> {
  private _before: BrushesBefore | undefined;
  // the id the first run deleted
  private _id = -1;
  // a copy of the deleted brush, which no list holds, and the place it had
  private _removed: { brush: Brush; index: number } | undefined;

  static tooldef() {
    return {
      uiname     : "Delete Brush",
      toolpath   : "brush.delete",
      description: "Delete the active brush",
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
    "brush.delete()": {
      requires: (p) => p.atLeast("tools.brushes", 2),
      writes  : terms(ACTIVE_BRUSH, UNDO_STACK),
    },
  };

  undoPre(ctx: ContextLike) {
    // what the delete first began with; a redo reads nothing from the state it finds
    this._before ??= brushesBefore(ctx);
  }

  calcUndoMem() {
    return 32 + (this._removed ? brushMem(this._removed.brush) : 0);
  }

  exec(ctx: ContextLike) {
    checkAgain(this, DeleteBrushOp.canRun(ctx));

    const tools = paintCtx(ctx).tools;
    const id = this._id >= 0 ? this._id : tools.activeBrush;
    const found = tools.brushes.findIndex((b) => b.id === id);
    if (this._id >= 0 && found < 0) {
      checkAgain(this, { reason: "The brush is gone." });
    }
    const index = Math.max(0, found);

    const [brush] = tools.brushes.splice(index, 1);
    this._id = brush.id;
    this._removed = { brush: copyBrush(brush), index };
    tools.activeBrush = tools.brushes[Math.min(index, tools.brushes.length - 1)].id;
    ctx.api.notifyChange();
  }

  undo(ctx: ContextLike) {
    const tools = paintCtx(ctx).tools;
    if (this._removed) {
      tools.brushes.splice(this._removed.index, 0, copyBrush(this._removed.brush));
      this._removed = undefined;
    }
    if (this._before) {
      tools.activeBrush = this._before.activeBrush;
      tools.idgen = this._before.idgen;
    }
    ctx.api.notifyChange();
  }
}
