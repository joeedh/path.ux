import fs from "fs";
import path from "path";
import { test as playwrightTest, type Page, type TestInfo } from "@playwright/test";

import { PAINT_PAGE, PLAYWRIGHT_HOST } from "../location";

// Recording the paint app's own specs. UXMODEL_RECORD_SPECS=1 turns the recorder on for every test
// of playwright/paint/ but the recorder's own and those that plant a fault, and each page's trace
// is written as JSON under UXMODEL_SPEC_TRACES, or playwright/paint/spec-traces (git-ignored)

/** The project that runs the touch specs on a phone, where paint starts its mobile shell. */
export const MOBILE_PROJECT = "Mobile Chrome";

/** Whether the specs are recorded. */
export const RECORD_SPECS = process.env.UXMODEL_RECORD_SPECS === "1";
export const SPEC_TRACE_DIR = process.env.UXMODEL_SPEC_TRACES ?? "playwright/paint/spec-traces";
/** Where the specs recorded on a phone leave theirs, apart so that no desktop rule reads them. */
export const PHONE_TRACE_DIR = path.join(SPEC_TRACE_DIR, "phone");

/** The page that holds the app and the recorder, which a recorded test loads in place of the app's. */
const READER_PAGE = `${PLAYWRIGHT_HOST}/paint/uxmodel/index.html`;
/** The pages a recorded test may ask for, each of which the recorder's page stands in for. */
const MAPPED = [PAINT_PAGE, READER_PAGE];

/** What a spec trace file holds besides the trace: the test it came from. */
export interface SpecTraceTest {
  readonly file: string;
  readonly title: string;
  /** Whether the test pins a fault of the app (its title begins with `FAULT`). */
  readonly fault: boolean;
  /** Which page load of the test the trace covers, from 0. */
  readonly part: number;
}

type RecordingWindow = {
  readPaintModel(): Promise<ReadModel>;
  uxRecorder: { start(schema: unknown): void; stop(): void; trace(): unknown };
};

/** What the reader gives of the app a trace speaks of: its schema, and what its controls say. */
interface ReadModel {
  readonly schema: unknown;
  readonly side: { readonly text: unknown };
}

interface Recording {
  readonly page: Page;
  readonly test: Omit<SpecTraceTest, "part">;
  readonly slug: string;
  /** Whether the test runs on a phone, where the reader shows the touch shell. */
  readonly phone: boolean;
  parts: number;
  started: boolean;
}

let recording: Recording | undefined;
// what was read once in each worker from the first recorded page, for each shell
const models: { desktop?: ReadModel; phone?: ReadModel } = {};

/**
 * Decides whether a test is recorded: not a test of the recorder, which records for itself, and
 * not one that plants a fault in the app or the tables.
 */
export function beginTest(page: Page, info: TestInfo) {
  const titles = info.titlePath.slice(1);
  const own = /uxmodel_recorder/.test(path.basename(info.file));
  if (!RECORD_SPECS || own || titles.some((t) => /planted/i.test(t))) {
    recording = undefined;
    return;
  }
  const file = path.basename(info.file);
  const title = titles.join(" > ");
  const slug = `${file.replace(/\.spec\.ts$/, "")}__${title}`
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .slice(0, 150);
  recording = {
    page,
    test   : { file, title, fault: titles.some((t) => t.startsWith("FAULT")) },
    slug   : info.repeatEachIndex > 0 ? `${slug}-r${info.repeatEachIndex}` : slug,
    phone  : info.project.name === MOBILE_PROJECT,
    parts  : 0,
    started: false,
  };
}

/** Writes the trace of the page the test recorded so far, if a recorder runs on it. */
async function saveTrace(rec: Recording) {
  if (!rec.started || rec.page.isClosed()) {
    return;
  }
  rec.started = false;
  const trace = await rec.page.evaluate(() => {
    const recorder = (window as unknown as RecordingWindow).uxRecorder;
    recorder.stop();
    return recorder.trace();
  });
  const part = rec.parts++;
  const dir = rec.phone ? PHONE_TRACE_DIR : SPEC_TRACE_DIR;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${rec.slug}.${part}.json`),
    JSON.stringify({ test: { ...rec.test, part }, trace })
  );
  const model = models[rec.phone ? "phone" : "desktop"];
  if (model !== undefined && !fs.existsSync(path.join(dir, "schema.json"))) {
    fs.writeFileSync(path.join(dir, "schema.json"), JSON.stringify(model.schema));
  }
  // the desktop's texts come from the review's sessions
  if (model !== undefined && rec.phone && !fs.existsSync(path.join(dir, "text.json"))) {
    fs.writeFileSync(path.join(dir, "text.json"), JSON.stringify(model.side.text));
  }
}

/** Ends a test: writes what its page recorded since the last load. */
export async function endTest() {
  const rec = recording;
  recording = undefined;
  if (rec !== undefined) {
    await saveTrace(rec);
  }
}

/** Loads the page that carries the recorder, and waits until the app is up. */
async function loadReader(page: Page, phone: boolean) {
  await page.goto(phone ? `${READER_PAGE}?mobile=1` : READER_PAGE);
  await page.waitForFunction(() => {
    type Ready = {
      C?: { screen?: { sareas: { area?: { view?: { canvas: { width: number } } } }[] } };
    };
    return (window as unknown as Ready).C?.screen?.sareas.some((s) => s.area?.view?.canvas.width);
  });
}

/**
 * Loads one of the app's pages. A recorded test's own page saves what it recorded, loads the page
 * that carries the recorder instead, and records from the moment the app is up. A page whose
 * address names its shell is loaded as it is and not recorded, except the touch shell's on a phone,
 * which is what the phone's schema describes. Any other page the recorder's page does not stand in
 * for is refused.
 */
export async function gotoApp(page: Page, url: string) {
  const rec = recording?.page === page ? recording : undefined;
  if (rec === undefined) {
    const phone = playwrightTest.info().project.name === MOBILE_PROJECT && !url.includes("mobile=");
    await page.goto(phone ? `${url}${url.includes("?") ? "&" : "?"}mobile=1` : url);
    return;
  }
  const asked = new URL(url);
  const shell = asked.searchParams.get("mobile");
  if (shell !== null && !(rec.phone && shell === "1")) {
    await saveTrace(rec);
    await page.goto(url);
    return;
  }
  asked.searchParams.delete("mobile");
  if (!MAPPED.includes(asked.href)) {
    throw new Error(
      `a recorded test asked for ${url}, and only ${MAPPED.join(" and ")} can be recorded`
    );
  }
  await saveTrace(rec);
  // reading the model drives the app through states, so it is read on a page of its own
  const which = rec.phone ? "phone" : "desktop";
  if (models[which] === undefined) {
    const reader = await page.context().newPage();
    await loadReader(reader, rec.phone);
    models[which] = await reader.evaluate(async () => {
      const { schema, side } = await (window as unknown as RecordingWindow).readPaintModel();
      return { schema, side: { text: side.text } };
    });
    await reader.close();
  }
  await loadReader(page, rec.phone);
  await page.evaluate(
    (schema) => (window as unknown as RecordingWindow).uxRecorder.start(schema),
    models[which]!.schema
  );
  rec.started = true;
  // a test that reloads the page itself loses the recorder, and what it recorded
  page.once("load", () => (rec.started = false));
}
