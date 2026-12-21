import { expect, type CDPSession, type Page } from "@playwright/test";

import { nextFrames } from "./app";

// helpers for the specs that drive the canvas with the gesture probe (paint/uxmodel/gesture_probe.ts)
// set, on the reader page; run `pnpm run build` first

export type Report = {
  machine: string;
  instance: number;
  run: number;
  from: string;
  on: string;
  row?: string;
  /** The row's place in its table, or -1 when the input was held. */
  index: number;
  to: string;
  facts: Record<string, string | boolean>;
};
export type ProbeRecord = {
  report: Report;
  input?: number;
  /** How many inputs the probe had heard when the report came. */
  arrival: number;
  command?: string;
  problems: string[];
};
/** An event the probe heard, with the canvas it went to and the machine state it found. */
export type ProbeInput = { type: string; instance?: number; state: string; reports: number };
export type ToolEvent = { phase: string; id: number; toolpath?: string; ended?: string };
export type Finished = {
  records: ProbeRecord[];
  events: ToolEvent[];
  end: string[];
  unaccounted: string[];
  /** The canvases' Area ids, in the order `docToPage` counts them. */
  areas: number[];
  inputs: ProbeInput[];
};
export type Plant =
  "target" | "from" | "fact" | "silent" | "keys" | "swap" | "widen" | "late" | "held" | "keyed";
type ProbeWindow = {
  gestureProbe: {
    start(): void;
    finish(): Finished;
    plant(which: Plant): void;
    tableRows(): string[];
  };
  toolActivity: { whenSettled(timeout?: number): Promise<boolean> };
  C: { api: { execTool(ctx: unknown, path: string): Promise<unknown> } };
};
type Point = { x: number; y: number };

/** The gesture ops, which change only a preview or the view and run as no row's command. */
const GESTURE_OPS = [
  "view.pan",
  "shape.create",
  "shape.pick_drag",
  "shape.corner_drag",
  "shape.box_select",
];

export function run(page: Page, path: string) {
  return page.evaluate((path) => {
    const C = (window as unknown as ProbeWindow).C;
    return C.api.execTool(C, path).then(() => undefined);
  }, path);
}

export function startProbe(page: Page) {
  return page.evaluate(() => (window as unknown as ProbeWindow).gestureProbe.start());
}

export function plant(page: Page, which: Plant) {
  return page.evaluate(
    (which) => (window as unknown as ProbeWindow).gestureProbe.plant(which),
    which
  );
}

export function tableRows(page: Page) {
  return page.evaluate(() => (window as unknown as ProbeWindow).gestureProbe.tableRows());
}

/** Waits for the input to settle, then returns what the probe holds. */
export async function finish(page: Page): Promise<Finished> {
  const settled = await page.evaluate(() =>
    (window as unknown as ProbeWindow).toolActivity.whenSettled(5000)
  );
  expect(settled).toBe(true);
  await nextFrames(page);
  return page.evaluate(() => (window as unknown as ProbeWindow).gestureProbe.finish());
}

/** The commands the toolstack ran past `canRun`, leaving out the gesture ops. */
function commandsRun(events: ToolEvent[]) {
  const refused = new Set(
    events.filter((e) => e.phase === "end" && e.ended === "refused").map((e) => e.id)
  );
  return events
    .filter((e) => e.phase === "start" && !refused.has(e.id))
    .map((e) => e.toolpath ?? "")
    .filter((path) => !GESTURE_OPS.includes(path));
}

/**
 * Every check of every report, every pointer event accounted for, each canvas back in its
 * start state, and the rows' commands what the toolstack ran.
 */
export function expectClean(done: Finished) {
  expect(done.records.flatMap((r) => r.problems)).toEqual([]);
  expect(done.unaccounted).toEqual([]);
  expect(done.end).toEqual([]);
  expect(commandsRun(done.events)).toEqual(done.records.flatMap((r) => r.command ?? []));
}

/** The rows reported, in order, as `machine row`; a held input shows as `held on`. */
export function rows(done: Finished) {
  return done.records.map(({ report: r }) => `${r.machine} ${r.row ?? `held ${r.on}`}`);
}

/** A press, a move of `dx` and a release, the move in `steps` steps. */
export async function pressDrag(page: Page, at: Point, dx: number, steps = 4) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(at.x + (dx * i) / steps, at.y);
  }
  await page.mouse.up();
}

/** Adds a vector layer, puts the app in shape mode with the select tool, and draws a rectangle. */
export async function shapeSetup(page: Page) {
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "toolmode.set(mode='SHAPE')");
  await run(page, "shape.add(x1=100 y1=100 x2=200 y2=200)");
  await run(page, "shape.select_none()");
  await run(page, "toolmode.set_shape_tool(tool='SELECT')");
  await nextFrames(page);
}

/** A touch screen, driven over CDP: the only input Playwright has that the page can cancel. */
export async function touchScreen(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  return new Touch(cdp);
}

export class Touch {
  constructor(private readonly cdp: CDPSession) {}

  async start(at: Point) {
    await this.cdp.send("Input.dispatchTouchEvent", {
      type       : "touchStart",
      touchPoints: [{ x: at.x, y: at.y, id: 1 }],
    });
  }

  async move(at: Point) {
    await this.cdp.send("Input.dispatchTouchEvent", {
      type       : "touchMove",
      touchPoints: [{ x: at.x, y: at.y, id: 1 }],
    });
  }

  async end() {
    await this.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  async cancel() {
    await this.cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  }
}

/**
 * Several fingers on a touch screen, driven over CDP. Each call sends every finger still down, as
 * CDP wants; a finger is named by its id.
 */
export class Fingers {
  private readonly down = new Map<number, Point>();

  constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    return new Fingers(cdp);
  }

  private points() {
    return [...this.down].map(([id, at]) => ({ x: at.x, y: at.y, id }));
  }

  async press(id: number, at: Point) {
    this.down.set(id, at);
    await this.cdp.send("Input.dispatchTouchEvent", {
      type       : "touchStart",
      touchPoints: this.points(),
    });
  }

  /** Moves the fingers named in `to`, together. */
  async move(to: Record<number, Point>) {
    for (const [id, at] of Object.entries(to)) {
      this.down.set(Number(id), at);
    }
    await this.cdp.send("Input.dispatchTouchEvent", {
      type       : "touchMove",
      touchPoints: this.points(),
    });
  }

  /** Cancels every finger, as the browser does when it takes the touches for itself. */
  async cancel() {
    this.down.clear();
    await this.cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  }

  async lift(id: number) {
    this.down.delete(id);
    await this.cdp.send("Input.dispatchTouchEvent", {
      type       : "touchEnd",
      touchPoints: this.points(),
    });
  }
}

/** Probe windows taken one after the other, as one; a command run between them is in neither. */
export function merge(...parts: Finished[]): Finished {
  return {
    records    : parts.flatMap((p) => p.records.map(({ input: _input, ...r }) => r)),
    events     : parts.flatMap((p) => p.events),
    end        : parts.flatMap((p) => p.end),
    unaccounted: parts.flatMap((p) => p.unaccounted),
    areas      : parts.at(-1)!.areas,
    // the inputs are counted again in each window, so a merge keeps no record's index
    inputs     : [],
  };
}
