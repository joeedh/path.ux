import { type Page } from "@playwright/test";

import { type MeasuredControl } from "../../paint/uxmodel/touch_measure";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { type TraceJSON } from "../../scripts/uxmodel/json_trace";
import { type SideTables } from "../../scripts/uxadapter/side";
import { UPDATE_HINT } from "../../buildtools/uxmodel/view_file";
import { expect, nextFrames, screenPasses, test } from "./app";
import { touchScreen } from "./gestures";
import { MOBILE_PROJECT } from "./spec_traces";
import { type RecorderWindow } from "./uxmodel_recorder_session";
import { paintTouchRules, waiveTouch } from "../../paint/uxmodel/rules_touch";
import { scrollRunsNothing } from "../../paint/uxmodel/rules_touch_custom";
import { readSchema } from "./uxmodel_run";
import { held, TOUCH_SESSIONS } from "./uxmodel_touch_sessions";
import { openPhoneReader, phoneOnly, type TouchWindow } from "./uxmodel_touch_view";
import { runView } from "./uxmodel_trace_view";

// Traces of real touches on the touch shell: a scroll that starts on each control, each gesture
// finished, and each gesture whose finger the system takes away. Run `pnpm run build` first

const VIEW = "tests/uxadapter/views/paint.touch-trace-findings.txt";
const REPORT = "paint/artifacts/uxmodel/touch/sessions-report.txt";
/** How far a finger moves along a scroller, in CSS pixels: well past what a tap may move. */
const SCROLL = 40;

type Source = { name: string; trace: TraceJSON };

/** Starts the recorder in the state the page is in, records `drive`, and returns its trace. */
async function record(page: Page, schema: SchemaJSON, drive: () => Promise<void>) {
  await screenPasses(page);
  await page.evaluate(
    (schema) => (window as unknown as RecorderWindow).uxRecorder.start(schema),
    schema
  );
  await drive();
  // the last input closes once it settles, so that stopping does not cut it short
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as RecorderWindow).uxRecorder.current().open === undefined
      )
    )
    .toBe(true);
  return page.evaluate(() => {
    const { uxRecorder } = window as unknown as RecorderWindow;
    uxRecorder.stop();
    return uxRecorder.trace();
  });
}

/** The controls of the state the page is in, measured, with where their scrollers are. */
async function measured(page: Page, schema: SchemaJSON): Promise<MeasuredControl[]> {
  const read = await page.evaluate(
    (s) => (window as unknown as TouchWindow).readSnapshot(s),
    schema
  );
  return (read.extras as { touch: MeasuredControl[] }).touch;
}

/** A control as it measures once it is scrolled into view, with the scrollers put back after. */
async function scrolledTo(page: Page, schema: SchemaJSON, id: string) {
  await page.evaluate((id) => (window as unknown as TouchWindow).showControl(id), id);
  await screenPasses(page);
  const shown = (await measured(page, schema)).find((c) => c.id === id);
  await page.evaluate(() => (window as unknown as TouchWindow).scrollBack());
  await screenPasses(page);
  return shown;
}

/** Puts a finger down in the middle of a control, moves it along the control's scroller, and lifts. */
async function scrollOn(page: Page, { box: [x, y, w, h], scrolls }: MeasuredControl) {
  const at = { x: x + w / 2, y: y + h / 2 };
  const touch = await touchScreen(page);
  await touch.start(at);
  for (let i = 1; i <= 4; i++) {
    const d = (SCROLL * i) / 4;
    await touch.move(scrolls === "x" ? { x: at.x - d, y: at.y } : { x: at.x, y: at.y - d });
    await nextFrames(page);
  }
  await touch.end();
  await screenPasses(page);
}

test("touch sessions: scrolls, gestures and lost fingers, under the touch rules", async ({
  page,
}) => {
  phoneOnly(MOBILE_PROJECT);
  test.setTimeout(480_000);

  await openPhoneReader(page);
  const { schema, side } = await page.evaluate(
    () =>
      (window as unknown as TouchWindow).readPaintModel() as Promise<{
        schema: SchemaJSON;
        side: SideTables;
      }>
  );
  const sources: Source[] = [];
  const wrong: string[] = [];

  for (const [name, session] of Object.entries(TOUCH_SESSIONS)) {
    await openPhoneReader(page);
    await session.setup?.(page);
    const before = await held(page);
    const trace = await record(page, schema, () => session.drive(page));
    sources.push({ name: `session ${name}`, trace });
    const same = JSON.stringify(before) === JSON.stringify(await held(page));
    if (same !== (session.leaves === "unchanged")) {
      wrong.push(`${name}: the app was left ${same ? "unchanged" : "changed"}`);
    }
  }

  // each control in a scroller, in the first phone state that shows it
  await openPhoneReader(page);
  const names = await page.evaluate(() => (window as unknown as TouchWindow).phoneStateNames());
  const seen = new Set<string>();
  for (const [i, name] of names.entries()) {
    await page.evaluate((i) => (window as unknown as TouchWindow).enterPhoneState(i), i);
    await screenPasses(page, 3);
    const fresh: MeasuredControl[] = [];
    for (const control of await measured(page, schema)) {
      if (control.scrolls === undefined || seen.has(control.id)) {
        continue;
      }
      // one out of view is measured again where a scroll puts it
      const shown = control.scrolledOut ? await scrolledTo(page, schema, control.id) : control;
      if (shown?.reached) {
        fresh.push(shown);
        seen.add(control.id);
      }
    }
    if (fresh.length === 0) {
      continue;
    }
    const trace = await record(page, schema, async () => {
      for (const control of fresh) {
        await page.evaluate((id) => (window as unknown as TouchWindow).showControl(id), control.id);
        await screenPasses(page);
        await scrollOn(page, control);
        await page.evaluate(() => (window as unknown as TouchWindow).scrollBack());
        await screenPasses(page);
      }
    });
    sources.push({ name: `session scrolls in ${name}`, trace });
  }

  runView({
    title   : "The touch sessions",
    view    : VIEW,
    report  : REPORT,
    spec    : "playwright/paint/uxmodel_touch_sessions.spec.ts",
    hint    : UPDATE_HINT,
    evidence: () => {
      const schemaRead = readSchema(schema);
      waiveTouch(schemaRead.model);
      return { schemaRead, sources };
    },
    rules: (model, source) => {
      const set = paintTouchRules(model, side.text);
      return source.startsWith("session scrolls in ")
        ? { ...set, rules: [...set.rules, scrollRunsNothing] }
        : set;
    },
  });
  expect(wrong, "what a session left behind").toEqual([]);
});
