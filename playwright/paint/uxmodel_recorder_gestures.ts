import { expect, type Page } from "@playwright/test";

import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { docToPage, nextFrames } from "./app";
import {
  finish as probeFinish,
  plant as probePlant,
  run,
  shapeSetup,
  startProbe,
  type Finished as ProbeFinished,
  type Plant as ProbePlant,
} from "./gestures";
import { canvasInstance } from "./uxmodel_canvases";
import {
  expectResults,
  finish,
  startRecording,
  type Finished,
  type RecorderWindow,
} from "./uxmodel_recorder_session";

// sessions of canvas gestures recorded with the gesture probe listening too, and the comparisons
// that hold the recorder's steps, instances and owners to what the probe saw

const SURFACE = "paint_canvas/surface:view";
const IDLE = "idle";

type Point = { x: number; y: number };

/** A gesture session: what it sets up before recording, and what it drives. */
export interface GestureSession {
  readonly setup?: (page: Page) => Promise<void>;
  /** Drives the session, and answers the canvases it pressed, by their order on the page. */
  readonly drive: (page: Page) => Promise<number[]>;
}

/** A press, `steps` moves of `dx`, and a release, or Escape before the release when `escape`. */
async function gesture(page: Page, at: Point, dx: number, escape = false, steps = 4) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(at.x + (dx * i) / steps, at.y);
  }
  if (escape) {
    await page.keyboard.press("Escape");
  }
  await page.mouse.up();
}

const atDoc = (page: Page, x: number, y: number, n = 0) => docToPage(page, x, y, n);

const shapeTool = (tool: string) => async (page: Page) => {
  await shapeSetup(page);
  await run(page, `toolmode.set_shape_tool(tool='${tool}')`);
  await nextFrames(page);
};

/** Each session once as it ends, and once called off with Escape part-way. */
function withEscape(
  name: string,
  setup: GestureSession["setup"],
  at: (page: Page) => Promise<Point>,
  dx: number,
  space = false
): Record<string, GestureSession> {
  const drive = (escape: boolean) => async (page: Page) => {
    const p = await at(page);
    if (space) {
      await page.mouse.move(p.x, p.y);
      await page.keyboard.down("Space");
    }
    await gesture(page, p, dx, escape);
    if (space) {
      await page.keyboard.up("Space");
    }
    return [0];
  };
  return {
    [name]             : { setup, drive: drive(false) },
    [`${name}, Escape`]: { setup, drive: drive(true) },
  };
}

export const SESSIONS: Record<string, GestureSession> = {
  ...withEscape("stroke", undefined, (page) => atDoc(page, 300, 300), 120),
  ...withEscape("Space pan", undefined, (page) => atDoc(page, 400, 400), 80, true),
  ...withEscape("create", shapeTool("RECT"), (page) => atDoc(page, 300, 300), 80),
  ...withEscape("pick with a drag", shapeTool("SELECT"), (page) => atDoc(page, 150, 150), 60),
  ...withEscape("box selection", shapeTool("SELECT"), (page) => atDoc(page, 300, 300), 120),
  "pick with no drag": {
    setup: shapeTool("SELECT"),
    drive: async (page) => {
      const at = await atDoc(page, 150, 150);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.up();
      return [0];
    },
  },
  "a key held during a stroke": {
    drive: async (page) => {
      const at = await atDoc(page, 300, 300);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 30, at.y);
      await page.keyboard.press("]");
      await page.mouse.move(at.x + 60, at.y);
      await page.mouse.up();
      return [0];
    },
  },
};

export type Recorded = { probe: ProbeFinished; done: Finished };

/** Records a session with the probe listening, writes its trace and reads it back Node-side. */
export async function recordSession(
  page: Page,
  schema: SchemaJSON,
  name: string,
  session: GestureSession,
  plants: { probe?: ProbePlant; recorder?: RecorderPlant } = {}
): Promise<Recorded & { pressed: number[] }> {
  await startRecording(page, schema, session.setup ? () => session.setup!(page) : undefined);
  await startProbe(page);
  if (plants.probe !== undefined) {
    await probePlant(page, plants.probe);
  }
  if (plants.recorder !== undefined) {
    await plantInRecorder(page, plants.recorder);
  }
  const pressed = await session.drive(page);
  const probe = await probeFinish(page);
  // the last input closes once it settles, so that stopping does not cut it short
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as RecorderWindow).uxRecorder.current().open === undefined
        ),
      { timeout: 5000 }
    )
    .toBe(true);
  const file = `gesture-${name.replace(/[^a-z0-9]+/gi, "-")}`;
  const done = await finish(page, schema, file);
  // a fault planted in the recorder makes its results no evidence of the app
  if (plants.recorder === undefined) {
    expectResults(file, done);
  }
  return { probe, done, pressed };
}

export const RECORDER_PLANTS = [
  "step on the neighbouring input",
  "owner left set",
  "cause dropped",
  "late report backdated",
] as const;
export type RecorderPlant = (typeof RECORDER_PLANTS)[number];

/** Plants a fault in the running recorder, by replacing one of its parts in the page. */
function plantInRecorder(page: Page, fault: RecorderPlant) {
  return page.evaluate((fault) => {
    type Event = { step?: unknown; facts?: unknown; takenBy: string };
    type Note = { step: unknown; facts?: unknown } | { machine: string };
    type Rec = {
      trace: Event[];
      stop(): void;
      noteOwner(machine: string | undefined, instance?: string): void;
      assign(cause: unknown, what: string, by: Note): void;
      inputOf: WeakMap<object, { index: number }>;
    };
    const r = (window as unknown as RecorderWindow).uxRecorder.current() as unknown as Rec;
    const assign = r.assign.bind(r);
    if (fault === "owner left set") {
      const noteOwner = r.noteOwner.bind(r);
      r.noteOwner = (machine, instance) => {
        if (machine !== undefined) {
          noteOwner(machine, instance);
        }
      };
    } else if (fault === "cause dropped") {
      // a note goes to the latest input, as a recorder attributing by arrival would
      r.assign = (_cause, what, by) => assign(undefined, what, by);
    } else if (fault === "late report backdated") {
      // a late row is written into the closed record of its cause
      r.assign = (cause, what, by) => {
        const input = cause === undefined ? undefined : r.inputOf.get(cause as object);
        const closed = input === undefined ? undefined : r.trace[input.index];
        if (input !== undefined && closed !== undefined && "step" in by) {
          r.trace[input.index] = {
            ...closed,
            step   : by.step,
            facts  : by.facts,
            takenBy: `machine ${(by.step as { machine: string }).machine}`,
          };
          return;
        }
        assign(cause, what, by);
      };
    } else {
      // the first step moves to the input after its own
      const stop = r.stop.bind(r);
      r.stop = () => {
        stop();
        const i = r.trace.findIndex((e) => e.step !== undefined);
        if (i >= 0 && i + 1 < r.trace.length) {
          const [a, b] = [r.trace[i], r.trace[i + 1]];
          r.trace[i] = { ...a, step: b.step, facts: b.facts, takenBy: b.takenBy };
          r.trace[i + 1] = { ...b, step: a.step, facts: a.facts, takenBy: a.takenBy };
        }
      };
    }
  }, fault);
}

const TYPE_OF: Record<string, string> = {
  pointerdown  : "pointer down",
  pointermove  : "pointer move",
  pointerup    : "pointer up",
  pointercancel: "pointer cancel",
  keydown      : "key",
};

type ProbeReport = ProbeFinished["records"][number];

/** A record the trace should hold: an input the probe heard, or a report that came late. */
type Expected =
  | { kind: "input"; at: number; type: string; reports: ProbeReport[] }
  | { kind: "late"; report: ProbeReport };

/**
 * The records the trace should hold, in order. A report is late when an input the trace records
 * arrived after its cause and before it, and then has a record of its own where it arrived.
 */
function expectedRecords(probe: ProbeFinished): Expected[] {
  const recorded = probe.inputs.map(
    (input) =>
      input.type === "keydown" ||
      (TYPE_OF[input.type] !== undefined && input.instance !== undefined)
  );
  // the last input the trace records before `n` inputs had been heard
  const lastBefore = (n: number) => recorded.slice(0, n).lastIndexOf(true);
  const late = (r: ProbeReport) => r.input !== undefined && lastBefore(r.arrival) > r.input;
  const out: Expected[] = [];
  probe.inputs.forEach((input, i) => {
    if (!recorded[i]) {
      return;
    }
    const reports = probe.records.filter((r) => r.input === i && !late(r));
    out.push({ kind: "input", at: i, type: input.type, reports });
    for (const report of probe.records.filter((r) => late(r) && lastBefore(r.arrival) === i)) {
      out.push({ kind: "late", report });
    }
  });
  return out;
}

/** The reports the probe heard after an input that followed their cause. */
export function lateReports(probe: ProbeFinished): ProbeReport[] {
  return expectedRecords(probe).flatMap((e) => (e.kind === "late" ? [e.report] : []));
}

/** The machine holding each canvas while the runs in `runs` are open, by instance id. */
function ownersOfRuns(runs: Map<number, ProbeReport["report"]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const report of runs.values()) {
    out[canvasInstance(report.instance)] ??= report.machine;
  }
  return out;
}

/**
 * Where the recorder disagrees with the probe: the records against the inputs and late reports
 * the probe saw, each step and taker against the report, the instance against the canvas
 * pressed, and the owners before and after each record against the runs the reports left open.
 */
export function gestureDisagreements({
  probe,
  done,
  pressed,
}: Recorded & { pressed: number[] }): string[] {
  const out: string[] = [];
  const expected = expectedRecords(probe);
  const traced = done.trace
    .map((event, index) => ({ event, index }))
    .filter(
      ({ event: e }) =>
        /^pointer (down|move|up|cancel) /.test(e.input) ||
        e.input.startsWith("key ") ||
        e.input.startsWith("other gesture ")
    );
  if (expected.length !== traced.length) {
    out.push(`the probe expects ${expected.length} records, and the trace has ${traced.length}`);
  }
  const canvases = new Set(pressed.map((n) => canvasInstance(probe.areas[n])));
  const traceIndex = new Map<number, number>();
  const runs = new Map<number, ProbeReport["report"]>();
  const same = (a: Record<string, string>, b: Record<string, string>) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const stepOf = (r: ProbeReport["report"]) => ({
    machine: r.machine,
    from   : r.from,
    on     : r.on,
    row    : r.index,
    to     : r.to,
    surface: SURFACE,
  });
  expected.slice(0, traced.length).forEach((want, i) => {
    const { event, index } = traced[i];
    const at = `${index} ${event.input}`;
    if (!same(event.owners.before, ownersOfRuns(runs))) {
      out.push(
        `${at}: the owners before are ${JSON.stringify(event.owners.before)}, and the probe has ${JSON.stringify(ownersOfRuns(runs))}`
      );
    }
    const reports = want.kind === "input" ? want.reports : [want.report];
    if (want.kind === "late") {
      const cause = traceIndex.get(want.report.input!);
      const row = `other gesture ${want.report.report.machine} ${want.report.report.index}`;
      if (event.input !== row || done.notes[index]?.causedBy !== cause) {
        out.push(`${at}: the probe has a late report of input ${cause} here`);
      }
    } else if (!event.input.startsWith(TYPE_OF[want.type])) {
      out.push(`${at}: the probe heard a ${want.type}`);
    } else {
      traceIndex.set(want.at, index);
    }
    const last = reports.at(-1)?.report;
    if (last === undefined) {
      if (event.step !== undefined || event.takenBy.startsWith("machine ")) {
        out.push(
          `${at}: no report, and the trace has ${event.takenBy} with step ${JSON.stringify(event.step)}`
        );
      }
      const startedLate =
        want.kind === "input" &&
        want.type === "pointerdown" &&
        probe.records.some((r) => r.input === want.at);
      if (startedLate && !/^unknown the press started /.test(event.takenBy)) {
        out.push(
          `${at}: its row came after its record closed, and it is taken by ${event.takenBy}`
        );
      }
    } else if (event.takenBy !== `machine ${last.machine}`) {
      out.push(`${at}: taken by ${event.takenBy}, and ${last.machine} reported it`);
    } else if (last.row === undefined) {
      if (event.step !== undefined || event.command !== undefined || event.ran !== false) {
        out.push(`${at}: held by ${last.machine}, and the trace has a step, a command or a run`);
      }
    } else {
      if (JSON.stringify(event.step) !== JSON.stringify(stepOf(last))) {
        out.push(
          `${at}: the step is ${JSON.stringify(event.step)}, and the probe saw ${JSON.stringify(stepOf(last))}`
        );
      }
      for (const [term, value] of event.facts ?? []) {
        if (last.facts[term.path] !== value) {
          out.push(
            `${at}: the fact ${term.path} is ${String(value)}, and was reported ${String(last.facts[term.path])}`
          );
        }
      }
      if (event.instance !== canvasInstance(last.instance) || !canvases.has(event.instance)) {
        out.push(
          `${at}: the instance is ${event.instance}, and the canvas pressed is ${canvasInstance(last.instance)}`
        );
      }
    }
    for (const { report } of reports) {
      if (report.to === IDLE) {
        runs.delete(report.run);
      } else {
        runs.set(report.run, report);
      }
    }
    if (!same(event.owners.after, ownersOfRuns(runs))) {
      out.push(
        `${at}: the owners after are ${JSON.stringify(event.owners.after)}, and the probe has ${JSON.stringify(ownersOfRuns(runs))}`
      );
    }
  });
  return out;
}
