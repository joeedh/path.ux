import { expect, test, type Page } from "@playwright/test";

import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { docToPage, nextFrames, screenPasses } from "./app";
import { run, shapeSetup, touchScreen } from "./gestures";
import { canvasViews, splitCanvas } from "./uxmodel_canvases";
import {
  gestureDisagreements,
  lateReports,
  RECORDER_PLANTS,
  recordSession,
  SESSIONS,
  type GestureSession,
} from "./uxmodel_recorder_gestures";
import { readModel, report, traceFindings } from "./uxmodel_recorder_session";
import { openReader } from "./uxmodel_states";

// The recorder on canvas gestures: each session recorded with the gesture probe listening, the
// recorder's steps, instances and owners held to what the probe saw, and the trace run through
// the checker Node-side. Run `pnpm run build` first; set UXMODEL_TRACES to keep the traces
// somewhere other than paint/artifacts

let schema: SchemaJSON;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  schema = await readModel(page);
  await page.close();
});

/** The violated results a recorded session's trace gives, as `rule subject: message`. */
function violated(done: Parameters<typeof report>[1]) {
  return traceFindings(done.model, done.trace)
    .findings.filter((f) => f.status === "violated" && f.tier === "trace")
    .map((f) => `${f.rule} ${f.subject}: ${f.message}`);
}

const TWO_CANVASES: GestureSession = {
  setup: splitCanvas,
  drive: async (page) => {
    for (const n of [0, 1]) {
      const at = await docToPage(page, 200, 200, n);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 40, at.y);
      await page.mouse.up();
    }
    return [0, 1];
  },
};

for (const [name, session] of Object.entries({ ...SESSIONS, "two canvases": TWO_CANVASES })) {
  test(`the recorder agrees with the gesture probe: ${name}`, async ({ page }) => {
    const recorded = await recordSession(page, schema, name, session);
    report(name, recorded.done);
    console.log(JSON.stringify({ session: name, violated: violated(recorded.done) }));
    expect(recorded.done.trace.some((e) => e.step !== undefined)).toBe(true);
    expect(gestureDisagreements(recorded)).toEqual([]);
  });
}

/** Waits until the probe has heard `n` reports. */
function reports(page: Page, n: number) {
  return page.waitForFunction(
    (n) => (window as unknown as ProbeWindow).gestureProbe.finish().records.length >= n,
    n
  );
}

/** Ends any stroke left waiting for a release that has already happened. */
async function escapeAll(page: Page) {
  for (let i = 0; i < 4; i++) {
    if (!(await page.evaluate(() => (window as unknown as LockWindow).C.toolstack.modal_running))) {
      return;
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(50);
  }
}

/**
 * A stroke whose start waits for the move after its press (the `held` plant), with one more move
 * after the start.
 */
const LATE_PRESS: GestureSession = {
  drive: async (page) => {
    const at = await docToPage(page, 300, 300);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 20, at.y);
    await reports(page, 1);
    await page.mouse.move(at.x + 40, at.y);
    await page.mouse.up();
    return [0];
  },
};

// sessions whose strokes start late (the `late` plant delays the start as a slow canRun would),
// and one that leaves a pan by Escape before a stroke
const LATE: Record<string, GestureSession & { late?: "late" | "held" }> = {
  "a stroke started late"                           : { ...LATE_PRESS, late: "held" },
  "two quick clicks, each stroke started late": {
    late : "late",
    drive: async (page) => {
      const at = await docToPage(page, 300, 300);
      for (const dx of [0, 30]) {
        await page.mouse.move(at.x + dx, at.y);
        await page.mouse.down();
        await page.mouse.up();
      }
      await reports(page, 2);
      await escapeAll(page);
      return [0];
    },
  },
  "a touch press while the mouse stroke starts late": {
    late : "late",
    drive: async (page) => {
      const touch = await touchScreen(page);
      const a = await docToPage(page, 300, 300);
      const b = await docToPage(page, 500, 300);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await touch.start(b);
      await touch.end();
      await reports(page, 2);
      await page.mouse.move(a.x + 40, a.y);
      await page.mouse.up();
      await escapeAll(page);
      return [0];
    },
  },
  "Escape during a pan, then a stroke": {
    drive: async (page) => {
      const p = await docToPage(page, 400, 400);
      await page.mouse.move(p.x, p.y);
      await page.keyboard.down("Space");
      await page.mouse.down();
      await page.mouse.move(p.x + 30, p.y);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.keyboard.up("Space");
      await page.mouse.down();
      await page.mouse.move(p.x + 60, p.y);
      await page.mouse.up();
      return [0];
    },
  },
};

for (const [name, session] of Object.entries(LATE)) {
  test(`the recorder agrees with the gesture probe: ${name}`, async ({ page }) => {
    const recorded = await recordSession(page, schema, name, session, {
      ...(session.late === undefined ? {} : { probe: session.late }),
    });
    report(name, recorded.done);
    expect(gestureDisagreements(recorded)).toEqual([]);
  });
}

test("a press reported after its record closed is recorded when the report comes", async ({
  page,
}) => {
  const recorded = await recordSession(page, schema, "late press", LATE_PRESS, { probe: "held" });
  const { trace } = recorded.done;
  const press = trace.findIndex((e) => e.input.startsWith("pointer down"));
  // the move before the stroke began closed the press's record, with no row noted
  expect(trace[press].step).toBeUndefined();
  expect(trace[press].takenBy).toMatch(/^unknown the press started paint\.stroke, whose gesture/);
  expect(trace[press].settled).toBe(false);
  expect(trace[press + 1].input).toMatch(/^pointer move/);
  expect(trace[press + 1].step).toBeUndefined();
  const late = trace[press + 2];
  expect(late.input).toBe("other gesture canvas.paint 5");
  expect(recorded.done.notes[press + 2].causedBy).toBe(press);
  expect(late.step?.to).toBe("stroking");
  expect(late.owners.before).toEqual({});
  expect(Object.values(late.owners.after)).toEqual(["canvas.paint"]);
  expect(trace[press + 3].step?.on).toBe("move");
});

const SECOND_POINTER: Record<string, GestureSession> = {
  "a second pointer during a stroke": {
    drive: async (page) => {
      const touch = await touchScreen(page);
      const a = await docToPage(page, 300, 300);
      const b = await docToPage(page, 500, 300);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x + 40, a.y);
      await touch.start(b);
      await touch.move({ x: b.x + 30, y: b.y });
      await touch.end();
      await page.mouse.move(a.x + 80, a.y);
      await page.mouse.up();
      return [0];
    },
  },
  "a second pointer during a pick": {
    setup: async (page) => {
      await shapeSetup(page);
      await run(page, "shape.add(x1=300 y1=100 x2=400 y2=200)");
      await run(page, "shape.select_none()");
      await nextFrames(page);
    },
    drive: async (page) => {
      const touch = await touchScreen(page);
      const s1 = await docToPage(page, 100, 150);
      const s2 = await docToPage(page, 300, 150);
      await page.mouse.move(s1.x, s1.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(s1.x + i * 10, s1.y);
      }
      await touch.start(s2);
      await touch.move({ x: s2.x + 30, y: s2.y + 30 });
      await touch.end();
      await page.mouse.up();
      return [0];
    },
  },
};

type ProbeWindow = { gestureProbe: { finish(): { records: unknown[] } } };

type LockWindow = {
  C: {
    toolstack: {
      modal_running: boolean;
      protect(label: string, cb: () => Promise<unknown>): Promise<unknown>;
    };
  };
  letGo(): void;
};

const LOCK_BUSY: GestureSession = {
  drive: async (page: Page) => {
    const at = await docToPage(page, 300, 300);
    await page.evaluate(() => {
      const w = window as unknown as LockWindow;
      void w.C.toolstack.protect(
        "pinned fault",
        () => new Promise<void>((resolve) => (w.letGo = resolve))
      );
    });
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y);
    await page.mouse.up();
    await page.evaluate(() => (window as unknown as LockWindow).letGo());
    await page.waitForFunction(() => (window as unknown as LockWindow).C.toolstack.modal_running);
    await nextFrames(page);
    // the stroke waits for a release that has already happened; Escape ends it
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !(window as unknown as LockWindow).C.toolstack.modal_running);
    return [0];
  },
};

/**
 * The lock-busy click, with a key pressed while the stroke waits; the lock frees inside that
 * key's dispatch, as an app's own key handler finishing the locked work would free it.
 */
const LOCK_BUSY_KEY: GestureSession = {
  drive: async (page: Page) => {
    const at = await docToPage(page, 300, 300);
    await page.evaluate(() => {
      const w = window as unknown as LockWindow;
      void w.C.toolstack.protect(
        "pinned fault",
        () => new Promise<void>((resolve) => (w.letGo = resolve))
      );
      window.addEventListener("keydown", () => w.letGo(), { once: true });
    });
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y);
    await page.mouse.up();
    await page.keyboard.press("]");
    await page.waitForFunction(() => (window as unknown as LockWindow).C.toolstack.modal_running);
    await nextFrames(page);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !(window as unknown as LockWindow).C.toolstack.modal_running);
    return [0];
  },
};

// the stroke's start is reported inside the key's dispatch; it is recorded once that dispatch is
// over, so the key keeps the command it ran and what it changed, and the late row follows it
test("a late report that comes inside another input's dispatch", async ({ page }) => {
  const recorded = await recordSession(page, schema, "lock busy, a key", LOCK_BUSY_KEY);
  report("lock busy, a key", recorded.done);
  expect(gestureDisagreements(recorded)).toEqual([]);
  const { trace, notes } = recorded.done;
  const press = trace.findIndex((e) => e.input.startsWith("pointer down"));
  const key = trace.findIndex((e) => e.input === "key ]");
  expect(trace[key]).toMatchObject({
    takenBy: "keymap toolmode.paint",
    command: "brush.step_radius(dir=1)",
    ran    : true,
  });
  expect(trace[key].notified).toContain("tools.brush.radius");
  expect(trace[key + 1].input).toBe("other gesture canvas.paint 5");
  expect(notes[key + 1].causedBy).toBe(press);
  expect(trace[key + 1].notified).not.toContain("tools.brush.radius");
});

// a second press while a gesture is open starts a second run from idle on the same canvas, so the
// trace's steps for that canvas do not chain, and the checker says so twice
for (const [name, session] of Object.entries(SECOND_POINTER)) {
  test(`FAULT: the checker finds the pinned fault in its trace: ${name}`, async ({ page }) => {
    const recorded = await recordSession(page, schema, name, session);
    report(name, recorded.done);
    const found = violated(recorded.done);
    console.log(JSON.stringify({ session: name, violated: found }));
    expect(gestureDisagreements(recorded)).toEqual([]);
    const machines = found.filter((f) => f.startsWith("conformance.machines "));
    expect(machines).toHaveLength(2);
    expect(machines[0]).toMatch(
      /pointer down .*starts in idle, and the step before it for that copy \(input \d+\) ended in (stroking|moving)/
    );
    expect(machines[1]).toMatch(
      /starts in (stroking|moving), and the step before it for that copy \(input \d+\) ended in idle/
    );
  });
}

// The stroke starts once the lock frees, after the release has passed, and its press row is
// recorded then, as a record of its own; the machine is in stroking from there with no button
// held, until Escape. Two quick clicks while a stroke is slow to start leave strokes stuck the
// same way
test("FAULT: a click while the toolstack's lock is busy", async ({ page }) => {
  const recorded = await recordSession(page, schema, "lock busy", LOCK_BUSY);
  report("lock busy", recorded.done);
  expect(gestureDisagreements(recorded)).toEqual([]);
  const { trace } = recorded.done;
  const press = trace.findIndex((e) => e.input.startsWith("pointer down"));
  const release = trace.findIndex((e) => e.input.startsWith("pointer up"));
  const started = trace.findIndex((e) => e.input.startsWith("other gesture "));
  expect(trace[press].step).toBeUndefined();
  expect(trace[release].owners.after).toEqual({});
  expect(started).toBeGreaterThan(release);
  expect(trace[started].step?.to).toBe("stroking");
  // the stroke's push onto the undo stack lands in the release's record, which therefore waits
  // on the stroke, so the cancel's restore is compared with no state it can trust; whether it
  // also still owes an update pass depends on how many of the screen's passes ran before the click
  expect(trace[release].settled).toBe(false);
  expect(trace[release].waitingOn?.[0]).toEqual({ kind: "tool", command: "paint.stroke" });
  expect(trace[release].waitingOn?.slice(1)).toEqual(
    (trace[release].waitingOn ?? []).length > 1
      ? [{ kind: "timer", name: "the screen's update pass" }]
      : []
  );
  console.log(
    JSON.stringify({
      session : "lock busy",
      records: trace.map(
        (e, i) =>
          `${i} ${e.input} | ${e.takenBy.slice(0, 70)} | ${e.step === undefined ? "-" : `${e.step.from}->${e.step.to}`} | ${JSON.stringify(e.owners.before)}->${JSON.stringify(e.owners.after)}`
      ),
      findings: traceFindings(recorded.done.model, recorded.done.trace)
        .findings.filter((f) => f.status !== "observed" && f.tier === "trace")
        .map((f) => `${f.status} ${f.rule}: ${f.message}`),
    })
  );
});

type EffectsWindow = {
  appFingerprint(schema: SchemaJSON): string;
  toolActivity: {
    start(): void;
    events(): { phase: string; toolpath?: string; command?: string }[];
    whenSettled(timeout?: number): Promise<boolean>;
  };
  uxRecorder: { start(schema: SchemaJSON): void; stop(): void };
};

/** What a session does to the app: its terms and undo stack, the tools it starts, and the views. */
async function sessionEffects(page: Page, session: GestureSession, record: boolean) {
  await openReader(page);
  await session.setup?.(page);
  await page.evaluate(() => (window as unknown as EffectsWindow).toolActivity.start());
  if (record) {
    await page.evaluate((s) => (window as unknown as EffectsWindow).uxRecorder.start(s), schema);
  }
  await session.drive(page);
  await page.evaluate(() => (window as unknown as EffectsWindow).toolActivity.whenSettled(5000));
  if (record) {
    await page.evaluate(() => (window as unknown as EffectsWindow).uxRecorder.stop());
  }
  // the screen's update passes move the wrangler's last area as they go, so both are read at rest
  await screenPasses(page);
  const events = await page.evaluate(() =>
    (window as unknown as EffectsWindow).toolActivity.events()
  );
  return {
    app: JSON.parse(
      await page.evaluate((s) => (window as unknown as EffectsWindow).appFingerprint(s), schema)
    ) as unknown,
    tools: events.filter((e) => e.phase !== "end").map((e) => e.command ?? e.toolpath),
    views: (await canvasViews(page)).map((v) => [v.zoom, v.panX, v.panY]),
  };
}

// recording a session must leave the app doing what it does unrecorded
for (const name of ["stroke", "Space pan", "create", "a key held during a stroke"]) {
  test(`a recorded session does what it does unrecorded: ${name}`, async ({ page }) => {
    const session = Object.entries(SESSIONS).find(([key]) => key.startsWith(name))![1];
    const off = await sessionEffects(page, session, false);
    const on = await sessionEffects(page, session, true);
    expect(on).toEqual(off);
  });
}

for (const fault of RECORDER_PLANTS) {
  test(`a fault planted in the recorder fails a gesture comparison: ${fault}`, async ({ page }) => {
    // the attribution faults show only where a report comes late
    const late = fault === "cause dropped" || fault === "late report backdated";
    const recorded = await recordSession(
      page,
      schema,
      `planted ${fault}`,
      late ? LATE_PRESS : SESSIONS.stroke,
      late ? { recorder: fault, probe: "held" } : { recorder: fault }
    );
    // a session whose report came in time would test nothing here, and pass
    expect(lateReports(recorded.probe).length).toBe(late ? 1 : 0);
    const caught = gestureDisagreements(recorded);
    console.log(JSON.stringify({ fault, caught: caught.slice(0, 3) }));
    expect(caught.length).toBeGreaterThan(0);
  });
}
