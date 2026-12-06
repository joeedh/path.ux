import type { CanRunResult, ContextLike } from "path.ux";
import {
  readSnapshot,
  schemaFromJSON,
  Selection,
  type AdapterContext,
  type SchemaJSON,
} from "path.ux/uxadapter";

import { start } from "../app";
import { setClipboardBackend } from "../core/clipboard";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { VectorLayer } from "../model/layer";
import { paintDeclarations } from "./declarations";
import { enterPaintState, readPaintModel } from "./read";

// the entry of the page a test loads to read the app's model: the app itself, plus a reader
// the test calls through the window

const state = start();
// the app's context, as the adapter reads it
const adapterCtx = state.ctx as unknown as AdapterContext;

type ToolClass = {
  canRun(ctx: ContextLike, toolop?: unknown): CanRunResult | Promise<CanRunResult>;
};
type ToolApi = {
  parseToolPath(path: string): ToolClass;
  createTool(ctx: unknown, path: string): unknown;
};

/** What `canRun` answers for one command id, asked as a menu row asks it; "" when it may run. */
async function refusal(id: string) {
  const api = state.ctx.api as unknown as ToolApi;
  const answer = api.parseToolPath(id).canRun(state.ctx as never, api.createTool(state.ctx, id));
  const later = answer instanceof Promise;
  const settled = await answer;
  const reason = settled === true ? "" : settled === false ? "refused" : settled.reason;
  return { reason, later };
}

/**
 * Puts an in-memory clipboard in place of the system's, which a test page cannot rely on. A
 * delay makes each read answer that many milliseconds later.
 */
function useMemoryClipboard(delay = 0) {
  let text = "";
  setClipboardBackend({
    readText: async () => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      return text;
    },
    writeText: async (next) => {
      text = next;
    },
  });
}

/** The step, in CSS pixels, at which `shapeTargets` asks the canvas what lies under a point. */
const PICK_STEP = 0.25;

/**
 * How wide the area is that takes a press on each shape a canvas can pick, in CSS pixels. Along
 * the horizontal and the vertical line through the middle of the shape's bounds, the canvas's
 * own `pick` (canvas_editor.ts:255-275) is asked at every step, and the shortest run of points
 * that pick the shape is kept.
 */
function shapeTargets() {
  const out: { canvas: number; shape: number; layer: number; zoom: number; run: number }[] = [];
  for (const sarea of adapterCtx.screen.sareas) {
    const canvas: unknown = sarea.area;
    const doc = canvas instanceof CanvasEditor ? canvas.doc : undefined;
    if (!(canvas instanceof CanvasEditor) || doc === undefined) {
      continue;
    }
    for (const layer of doc.layers) {
      if (!(layer instanceof VectorLayer) || !layer.visible || layer.locked) {
        continue;
      }
      for (const shape of layer.shapes) {
        const b = shape.bounds();
        const cx = canvas.panX + ((b.x1 + b.x2) / 2) * canvas.zoom;
        const cy = canvas.panY + ((b.y1 + b.y2) / 2) * canvas.zoom;
        const reach = (Math.max(b.x2 - b.x1, b.y2 - b.y1) / 2 + shape.strokeWidth) * canvas.zoom;
        const runs: number[] = [];
        for (const [ax, ay] of [
          [1, 0],
          [0, 1],
        ]) {
          let run = 0;
          for (let t = -reach - 20; t <= reach + 20; t += PICK_STEP) {
            const hit = canvas.pick(cx + ax * t, cy + ay * t);
            if (hit.kind === "shape" && hit.id === shape.id) {
              run += PICK_STEP;
            } else if (run > 0) {
              runs.push(run);
              run = 0;
            }
          }
          if (run > 0) {
            runs.push(run);
          }
        }
        if (runs.length > 0) {
          const run = Math.min(...runs);
          out.push({
            canvas: canvas._area_id,
            shape : shape.id,
            layer : layer.id,
            zoom  : canvas.zoom,
            run,
          });
        }
      }
    }
  }
  return { shapeTargets: out };
}

/** One snapshot of the app against the schema a test read from it, with the shapes' targets. */
function snapshot(schema: SchemaJSON) {
  const { model } = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
  return readSnapshot(adapterCtx, {
    model,
    families: paintDeclarations.families,
    extras  : shapeTargets,
  });
}

Object.assign(window, {
  readSnapshot   : snapshot,
  readPaintModel : () => readPaintModel(state.ctx),
  enterPaintState: (i: number) => enterPaintState(state.ctx, i),
  refusals: async (ids: string[]) =>
    Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await refusal(id)]))),
  useMemoryClipboard,
});
