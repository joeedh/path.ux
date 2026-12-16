import type { Container } from "../../core/ui";
import type { IContextBase } from "../../core/context_base";
import type { ToolOp } from "../../path-controller/toolsys/toolop";
import { UndoFlags } from "../../path-controller/toolsys/toolop";
import { Curve1D } from "../../path-controller/curve/curve1d";

/** What a curve widget hands its editor: where the curve is, and how to write and draw it. */
export interface CurveEditorBinding {
  /** The curve's datapath in `ctx().api`. */
  readonly path: string;
  /** The context the editor's controls and tools write through. */
  ctx(): IContextBase;
  /** Whether the editor's writes leave undo steps; read at each write. */
  toolUndo(): boolean;
  /** The widget's mass-set path joined with `sub`, a path below the curve, if it has one. */
  massPath(sub: string): string | undefined;
  /** The canvas the widget draws the curve on. */
  readonly canvas: HTMLCanvasElement;
  /** The canvas transform the curve is drawn with: a scale, then an offset in curve units. */
  readonly drawTransform: [number, [number, number]];
  /** Redraws the canvas. */
  redraw(): void;
  /** Whether the widget is disabled, as for a read-only curve; the editor then starts nothing. */
  disabled(): boolean;
}

/**
 * The controls for one type of curve, built into a curve widget. Each control writes the curve
 * through a datapath below `binding.path`, so its writes are undoable as any bound control's are.
 */
export class CurveEditor {
  binding!: CurveEditorBinding;

  /** Builds the editor's controls into `container`. */
  build(container: Container, binding: CurveEditorBinding): void {
    this.binding = binding;
  }

  /** Removes whatever `build` added outside `container`, such as canvas listeners. */
  destroy(): void {}

  /** Draws what the editor adds over the curve; `g` is already in curve units. */
  draw(_g: CanvasRenderingContext2D): void {}

  /** A path below the curve, as `sub` names it relative to the curve. */
  subPath(sub: string): string {
    return `${this.binding.path}.${sub}`;
  }

  /** The curve the binding names, or undefined when the path does not resolve to one. */
  curve(): Curve1D | undefined {
    const ctx = this.binding.ctx();
    try {
      const curve = ctx.api.getValue(ctx, this.binding.path);
      return curve instanceof Curve1D ? curve : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Runs one of the curve tools on the bound curve. It leaves no undo step when the widget's
   * writes leave none or when `step` is false.
   */
  runTool(
    tool: string | ToolOp,
    inputs: Record<string, unknown> = {},
    step = true,
    event?: PointerEvent,
    ctx: IContextBase = this.binding.ctx()
  ): Promise<void> {
    const op =
      typeof tool === "string"
        ? ctx.api.createTool<ToolOp>(ctx, tool, { dataPath: this.binding.path, ...inputs })
        : tool;

    if (!(step && this.binding.toolUndo())) {
      op.undoflag = (op.undoflag ?? 0) | UndoFlags.NO_UNDO;
    }

    return ctx.api.execTool(ctx, op, undefined, undefined, event).then(() => undefined);
  }
}

export type CurveEditorClass = new () => CurveEditor;

const editors = new Map<string, CurveEditorClass>();

/**
 * Makes `cls` the editor of the curve type whose `define().typeName` is `typeName`. A curve type
 * with no registered editor falls back to its deprecated `makeGUI`.
 */
export function registerCurveEditor(typeName: string, cls: CurveEditorClass): void {
  editors.set(typeName, cls);
}

/** The editor registered for the curve type `typeName`, if any. */
export function getCurveEditor(typeName: string): CurveEditorClass | undefined {
  return editors.get(typeName);
}
