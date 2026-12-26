// first, so that the recorder hears each input ahead of every listener path.ux and the app add
import "path.ux/uxadapter/input_tap";
import { installReader, Selection, type AdapterContext, type SchemaJSON } from "path.ux/uxadapter";

import { start } from "../app";
import { setClipboardBackend } from "../core/clipboard";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { VectorLayer } from "../model/layer";
import { paintDeclarationsFor } from "./declarations_phone";
import { noteGestures } from "./gesture_notes";
import { phoneClosings, phoneStates } from "./phone_states";
import { enterPaintState, enterPhoneState, readPaintModel, touchShell } from "./read";
// puts gestureProbe on the window, for the spec that holds the gesture tables to the app
import "./gesture_probe";
import { measureTouch, scrollBack, showControl } from "./touch_measure";
import { appFingerprint } from "./unchanged";

// the entry of the page a test loads to read the app's model: the app itself, plus a reader
// the test calls through the window

const state = start();
// the model cannot describe a write made by a timer (J103), so the refusal stays until the next
// attempt, as it did before J55
state.refusalTimeout = Infinity;
// the app's context, as the adapter reads it
const adapterCtx = state.ctx as unknown as AdapterContext;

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
          for (let t = -reach - 40; t <= reach + 40; t += PICK_STEP) {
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

/** What a read of the running shell takes from its declarations. */
function readDeclared() {
  const { families, surfaces, shell } = paintDeclarationsFor(touchShell(state.ctx));
  return { families, surfaces, shell };
}

// the generic half of the window API; paint's own follows
installReader({
  ctx           : adapterCtx,
  protocols     : [Selection],
  declared      : readDeclared,
  snapshotExtras: (_ctx, drawn) => ({
    ...shapeTargets(),
    ...(touchShell(state.ctx) ? measureTouch(state.ctx, drawn) : {}),
  }),
  noteRecording : noteGestures,
});

Object.assign(window, {
  readPaintModel : () => readPaintModel(state.ctx),
  enterPaintState: (i: number) => enterPaintState(state.ctx, i),
  enterPhoneState: (i: number) => enterPhoneState(state.ctx, i),
  phoneStateNames: () => phoneStates.map((each) => each.name),
  phoneClosings,
  scrollBack,
  showControl,
  useMemoryClipboard,
  // for a test that a read changes nothing
  appFingerprint: (schema: SchemaJSON) => appFingerprint(state, schema),
});
