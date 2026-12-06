// first, so that the recorder hears each input ahead of every listener path.ux and the app add
import "path.ux/scripts/uxadapter/input_tap.js";
import type { CanRunResult, ContextLike } from "path.ux";
import {
  InUseTracker,
  readLive,
  readSnapshot,
  Recorder,
  schemaFromJSON,
  Selection,
  traceToJSON,
  type AdapterContext,
  type SchemaJSON,
  type TraceJSON,
  type TraceStateJSON,
} from "path.ux/uxadapter";

import {
  isSettled,
  onToolEvent,
  setActivityTracking,
  whenSettled,
  type ToolEvent,
} from "path.ux/scripts/path-controller/toolsys/activity.js";
import {
  ReadRecorder,
  canRunReads,
} from "path.ux/scripts/path-controller/toolsys/read_recorder.js";

import { start } from "../app";
import { setClipboardBackend } from "../core/clipboard";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { VectorLayer } from "../model/layer";
import { paintDeclarations } from "./declarations";
import { noteGestures } from "./gesture_notes";
import { enterPaintState, readPaintModel } from "./read";
// puts gestureProbe on the window, for the spec that holds the gesture tables to the app
import "./gesture_probe";
import { appFingerprint } from "./unchanged";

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

// the canvas that last received input, heard from the page's load; a recorder carries it on
const tracker = new InUseTracker(adapterCtx);
let stopTracker = tracker.listen();
let recorder: Recorder | undefined;
let stopNotes = () => {};

/** One snapshot of the app against the schema a test read from it, with the shapes' targets. */
function snapshot(schema: SchemaJSON) {
  const { model } = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
  return readSnapshot(adapterCtx, {
    model,
    families: paintDeclarations.families,
    surfaces: paintDeclarations.surfaces,
    extras  : shapeTargets,
    inUse   : () => tracker.current(model),
  });
}

/** Starts recording a trace against the schema a test read, replacing any trace kept before. */
function startRecorder(schema: SchemaJSON, timeout?: number) {
  recorder?.stop();
  stopNotes();
  stopTracker();
  stopTracker = () => {};
  const { model, terms } = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
  recorder = new Recorder(adapterCtx, {
    model,
    families: paintDeclarations.families,
    surfaces: paintDeclarations.surfaces,
    timeout,
    tracker,
  });
  recorder.start();
  stopNotes = noteGestures(terms);
}

/** Stops the recorder, which keeps its trace, and hears the instance in use again. */
function stopRecorder() {
  if (recorder?.recording === true) {
    stopNotes();
    stopNotes = () => {};
    recorder.stop();
    stopTracker = tracker.listen();
  }
}

/**
 * One state's owners written by instance: each instance record carries the machine that holds it,
 * and the top-level owner is only one no instance names.
 */
function ownersByInstance(
  state: TraceStateJSON,
  owners: ReadonlyMap<string, string>
): TraceStateJSON {
  const { instances, ...rest } = state;
  // undefined leaves the owner out once the trace is written as text
  return {
    ...rest,
    owner: owners.get(""),
    ...(instances === undefined
      ? {}
      : {
          instances: instances.map((record) => {
            const owner = owners.get(record.id);
            return owner === undefined ? record : { ...record, owner };
          }),
        }),
  };
}

/** The trace's JSON with each state's owner written for each instance. */
function traceWithOwners(r: Recorder): TraceJSON {
  // each state written in place, so that each can carry its own owners
  const json = traceToJSON(r.trace, { inline: true });
  const side = (state: number | TraceStateJSON, owners: ReadonlyMap<string, string>) =>
    typeof state === "number" ? state : ownersByInstance(state, owners);
  return {
    ...json,
    events: json.events.map((event, i) => ({
      ...event,
      before: side(event.before, r.ownersOf(r.trace[i].before)),
      after : side(event.after, r.ownersOf(r.trace[i].after)),
    })),
  };
}

function recorded() {
  if (recorder === undefined) {
    throw new Error("no recorder has been started");
  }
  return recorder;
}

type ListData = {
  getIter?(api: unknown, owner: unknown): Iterable<unknown>;
  getKey(api: unknown, owner: unknown, item: unknown): unknown;
};
type ReadApi = ToolApi & {
  getValue(ctx: unknown, path: string): unknown;
  resolvePath(ctx: unknown, path: string): { value: unknown; dpath?: { data: unknown } };
};

/**
 * A term's value as the adapter evaluates it: a list reads as its members' keys, which a
 * membership test needs and a length test reads on the way.
 */
function termValue(api: ReadApi, ctx: unknown, term: string) {
  const found = api.resolvePath(ctx, term);
  const list = found.dpath?.data as ListData | undefined;
  if (typeof list?.getIter === "function") {
    const owner = found.value;
    return Array.from(list.getIter(api, owner), (item) => list.getKey(api, owner, item));
  }
  return api.getValue(ctx, term);
}

/**
 * What each command's `canRun` reads in the app's present state, and what each term's datapath
 * reads, through one recorder so that one object is named alike in both. The active layer's
 * facts are made afresh on each read, and each is named by where it was reached
 * (`ctx.activeLayer`), so the reads made on them are recorded alike too.
 */
async function readsNow(ids: string[], terms: string[]) {
  const api = state.ctx.api as unknown as ReadApi;
  const recorder = new ReadRecorder();
  const termReads: Record<string, string[]> = {};
  for (const term of terms) {
    termReads[term] = (await recorder.run(state.ctx, (ctx) => termValue(api, ctx, term))).reads;
  }
  const commands: Record<string, Awaited<ReturnType<typeof canRunReads>>> = {};
  for (const id of ids) {
    const cls = api.parseToolPath(id);
    commands[id] = await canRunReads(
      recorder,
      state.ctx as never,
      cls as never,
      api.createTool(state.ctx, id)
    );
  }
  return { terms: termReads, commands };
}

/** The tool events since `startActivity`, for a test of the routes. */
let toolEvents: ToolEvent[] = [];
let stopEvents = () => {};

function startActivity() {
  stopEvents();
  setActivityTracking(true);
  toolEvents = [];
  stopEvents = onToolEvent((event) => toolEvents.push(event));
}

Object.assign(window, {
  readsNow,
  toolActivity: {
    start      : startActivity,
    events     : () => toolEvents,
    settled    : () => isSettled(),
    whenSettled: async (timeout?: number) => (await whenSettled(timeout)).settled,
  },
  readSnapshot   : snapshot,
  readPaintModel : () => readPaintModel(state.ctx),
  enterPaintState: (i: number) => enterPaintState(state.ctx, i),
  refusals: async (ids: string[]) =>
    Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await refusal(id)]))),
  useMemoryClipboard,
  // for a test that a read changes nothing
  appFingerprint: (schema: SchemaJSON) => appFingerprint(state, schema),
  readLiveNow: (schema: SchemaJSON) => {
    const { model } = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
    readLive(adapterCtx, {
      model,
      families: paintDeclarations.families,
      surfaces: paintDeclarations.surfaces,
    });
  },
  uxRecorder: {
    start  : startRecorder,
    stop   : stopRecorder,
    trace  : () => traceWithOwners(recorded()),
    notes  : () => recorded().notes,
    inUse  : () => recorded().inUse(),
    // what a test waits on, without the states
    inputs: () =>
      recorded().trace.map((event) => ({
        input   : event.input,
        command : event.command,
        instance: event.instance,
        takenBy : event.takenBy,
        settled : event.settled,
      })),
    // the recorder itself, for a test that plants a fault in it
    current: () => recorded(),
    stats: () => {
      const r = recorded();
      return {
        reads   : r.reads,
        between : { notified: [...r.between.notified] },
        distinct: new Set(r.trace.flatMap((event) => [event.before, event.after])).size,
      };
    },
  },
});
