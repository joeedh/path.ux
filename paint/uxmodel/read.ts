import {
  readApp,
  type AdapterContext,
  type AdapterOutput,
  type AppStateDef,
} from "path.ux/uxadapter";

import { ToolPaths } from "../core/toolpaths";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { paintDeclarations } from "./declarations";
import { withGestureMachines } from "./machines";

type PaintAdapterContext = AdapterContext & {
  readonly api: { execTool(ctx: unknown, path: string): Promise<unknown> };
  readonly screen: AdapterContext["screen"] & {
    readonly sareas: Iterable<{ readonly area?: unknown }>;
    splitArea(sarea: unknown, t?: number, horiz?: boolean): unknown;
    solveAreaConstraints(): void;
    completeSetCSS(): void;
  };
};

async function run(ctx: PaintAdapterContext, path: string) {
  await ctx.api.execTool(ctx, path);
}

/**
 * The states the paint app's controls are read in, in order. The other mode's controls are not
 * built, the shape panel is built when a shape first becomes active, and a second canvas brings
 * a second copy of every canvas control.
 */
export const paintStates: readonly AppStateDef<PaintAdapterContext>[] = [
  { name: "paint mode", enter: (ctx) => run(ctx, ToolPaths.MODE_PAINT) },
  { name: "shape mode", enter: (ctx) => run(ctx, ToolPaths.MODE_SHAPE) },
  {
    name : "shape mode, active shape",
    enter: async (ctx) => {
      await run(ctx, ToolPaths.LAYER_NEW_VECTOR);
      await run(ctx, "shape.add(x1=20 y1=20 x2=120 y2=90)");
    },
  },
  {
    name : "two canvases",
    enter: (ctx) => {
      const canvas = [...ctx.screen.sareas].find((sarea) => sarea.area instanceof CanvasEditor);
      ctx.screen.splitArea(canvas, 0.5, false);
      ctx.screen.solveAreaConstraints();
      ctx.screen.completeSetCSS();
    },
  },
];

/** Each canvas editor's own view, which the model leaves out until it has instances. */
function canvasViews(ctx: PaintAdapterContext) {
  const canvases = [...ctx.screen.sareas].flatMap((sarea) =>
    sarea.area instanceof CanvasEditor ? [sarea.area] : []
  );
  return {
    canvases: canvases.map((canvas) => ({
      areaId   : canvas._area_id,
      zoom     : canvas.zoom,
      panX     : canvas.panX,
      panY     : canvas.panY,
      spaceDown: canvas.spaceDown,
    })),
  };
}

/** Puts the app in the paint state of index `i`, from the one before it, for a test's own count. */
export function enterPaintState(ctx: object, i: number): Promise<void> {
  return Promise.resolve(paintStates[i].enter(ctx as PaintAdapterContext));
}

/**
 * Reads the running paint app into the UX model's JSON form, with the side tables the model has
 * no field for. It puts the app through `paintStates`, so it leaves the app changed.
 */
export function readPaintModel(ctx: object): Promise<AdapterOutput> {
  return readApp(ctx as PaintAdapterContext, {
    states      : paintStates,
    declare     : paintDeclarations,
    excludeTerms: ["toolDefaults", "last_tool", "activeArea"],
    stateExtras : canvasViews,
  }).then(withGestureMachines);
}
