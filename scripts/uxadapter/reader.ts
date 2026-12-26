import { isSettled, onToolEvent, setActivityTracking, whenSettled } from "../core/tool_activity";
import type { ToolEvent } from "../core/tool_activity";
import { canRunReads, ReadRecorder } from "../path-controller/toolsys/read_recorder";
import { schemaFromJSON, type SchemaCode, type SchemaJSON } from "../uxmodel/json";
import { traceToJSON } from "../uxmodel/json_trace";
import { InUseTracker } from "./in_use";
import { Recorder } from "./recorder";
import { readLive, readSnapshot } from "./snapshot";
import type { AdapterContext } from "./read_app";
import type { SnapshotOptions } from "./snapshot";

// The page half of a reader: the generic functions a test calls through the window, built on an
// app's context. An app adds its own beside them, and keeps the app-specific parts as options

/** What an app tells the reader about itself. */
export interface ReaderOptions {
  /** The app's context, as the adapter reads it. */
  readonly ctx: AdapterContext;
  /** The protocols the app's claims name, which a schema read back from JSON needs. */
  readonly protocols?: SchemaCode["protocols"];
  /** The declarations a snapshot and a recorder take, read afresh on each use. */
  readonly declared?: () => Pick<SnapshotOptions, "families" | "surfaces" | "shell">;
  /** Values the app keeps beside each snapshot. */
  readonly snapshotExtras?: SnapshotOptions["extras"];
  /** Starts a note of what the app does that no listener sees; the result stops it. */
  readonly noteRecording?: (terms: ReturnType<typeof schemaFromJSON>["terms"]) => () => void;
}

type ToolClass = { canRun(ctx: unknown, toolop?: unknown): unknown };
type ToolApi = {
  parseToolPath(path: string): ToolClass;
  createTool(ctx: unknown, path: string): unknown;
  getValue(ctx: unknown, path: string): unknown;
  resolvePath(ctx: unknown, path: string): { value: unknown; dpath?: { data: unknown } };
};
type ListData = {
  getIter?(api: unknown, owner: unknown): Iterable<unknown>;
  getKey(api: unknown, owner: unknown, item: unknown): unknown;
};

/**
 * A term's value as the adapter evaluates it: a list reads as its members' keys, which a
 * membership test needs and a length test reads on the way.
 */
function termValue(api: ToolApi, ctx: unknown, term: string) {
  const found = api.resolvePath(ctx, term);
  const list = found.dpath?.data as ListData | undefined;
  if (typeof list?.getIter === "function") {
    const owner = found.value;
    return Array.from(list.getIter(api, owner), (item) => list.getKey(api, owner, item));
  }
  return api.getValue(ctx, term);
}

/**
 * Installs the reader's generic functions on the window, under the names the harness calls, and
 * returns them. Create the reader as early as the page can, since the in-use tracker only hears
 * the input that comes after it.
 */
export function installReader(options: ReaderOptions) {
  const { ctx } = options;
  const protocols = options.protocols ?? [];
  const api = ctx.api as unknown as ToolApi;
  const read = (schema: SchemaJSON) => schemaFromJSON(schema, { protocols, terms: [] });
  const declared = () => options.declared?.() ?? {};

  /** What `canRun` answers for one command id, asked as a menu row asks it; "" when it may run. */
  async function refusal(id: string) {
    const answer = api.parseToolPath(id).canRun(ctx, api.createTool(ctx, id));
    const later = answer instanceof Promise;
    const settled = (await answer) as true | false | { reason: string };
    const reason = settled === true ? "" : settled === false ? "refused" : settled.reason;
    return { reason, later };
  }

  // the canvas that last received input, heard from the page's load; a recorder carries it on
  const tracker = new InUseTracker(ctx);
  let stopTracker = tracker.listen();
  let recorder: Recorder | undefined;
  let stopNotes = () => {};

  const recorded = () => {
    if (recorder === undefined) {
      throw new Error("no recorder has been started");
    }
    return recorder;
  };

  /** What each command's `canRun` reads in the app's present state, and what each term reads. */
  async function readsNow(ids: string[], terms: string[]) {
    const reads = new ReadRecorder();
    const termReads: Record<string, string[]> = {};
    for (const term of terms) {
      termReads[term] = (await reads.run(ctx, (c) => termValue(api, c, term))).reads;
    }
    const commands: Record<string, Awaited<ReturnType<typeof canRunReads>>> = {};
    for (const id of ids) {
      commands[id] = await canRunReads(
        reads,
        ctx as never,
        api.parseToolPath(id) as never,
        api.createTool(ctx, id)
      );
    }
    return { terms: termReads, commands };
  }

  let toolEvents: ToolEvent[] = [];
  let stopEvents = () => {};

  const functions = {
    readsNow,
    toolActivity: {
      start: () => {
        stopEvents();
        setActivityTracking(true);
        toolEvents = [];
        stopEvents = onToolEvent((event) => toolEvents.push(event));
      },
      events     : () => toolEvents,
      settled    : () => isSettled(),
      whenSettled: async (timeout?: number) => (await whenSettled(timeout)).settled,
    },
    refusals: async (ids: string[]) =>
      Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await refusal(id)]))),
    readSnapshot: (schema: SchemaJSON) => {
      const { model } = read(schema);
      return readSnapshot(ctx, {
        model,
        ...declared(),
        ...(options.snapshotExtras === undefined ? {} : { extras: options.snapshotExtras }),
        inUse: () => tracker.current(model),
      });
    },
    // the canvas in use while no recorder runs, as the tracker heard it
    inUseNow    : (schema: SchemaJSON) => tracker.current(read(schema).model),
    readLiveNow: (schema: SchemaJSON) => {
      readLive(ctx, { model: read(schema).model, ...declared() });
    },
    uxRecorder: {
      start: (schema: SchemaJSON, timeout?: number) => {
        recorder?.stop();
        stopNotes();
        stopTracker();
        stopTracker = () => {};
        const { model, terms } = read(schema);
        recorder = new Recorder(ctx, { model, ...declared(), timeout, tracker });
        recorder.start();
        stopNotes = options.noteRecording?.(terms) ?? (() => {});
      },
      stop: () => {
        if (recorder?.recording === true) {
          stopNotes();
          stopNotes = () => {};
          recorder.stop();
          stopTracker = tracker.listen();
        }
      },
      trace  : () => traceToJSON(recorded().trace),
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
  };

  Object.assign(window, functions);
  return functions;
}
