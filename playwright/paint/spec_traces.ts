import fs from "fs";
import path from "path";
import { test as playwrightTest, type Page, type TestInfo } from "@playwright/test";

import { PAINT_PAGE, PLAYWRIGHT_HOST } from "../location";

// Recording the paint app's own specs. UXMODEL_RECORD_SPECS=1 turns the recorder on for every test
// of playwright/paint/ but the recorder's own and those that plant a fault, and each page's trace
// is written as JSON under UXMODEL_SPEC_TRACES, or playwright/paint/spec-traces (git-ignored)

/** Whether the specs are recorded. */
export const RECORD_SPECS = process.env.UXMODEL_RECORD_SPECS === "1";
export const SPEC_TRACE_DIR = process.env.UXMODEL_SPEC_TRACES ?? "playwright/paint/spec-traces";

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
  readPaintModel(): Promise<{ schema: unknown }>;
  uxRecorder: { start(schema: unknown): void; stop(): void; trace(): unknown };
};

interface Recording {
  readonly page: Page;
  readonly test: Omit<SpecTraceTest, "part">;
  readonly slug: string;
  parts: number;
  started: boolean;
}

let recording: Recording | undefined;
// the schema, read once in each worker from the first recorded page
let schema: unknown;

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
  fs.mkdirSync(SPEC_TRACE_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(SPEC_TRACE_DIR, `${rec.slug}.${part}.json`),
    JSON.stringify({ test: { ...rec.test, part }, trace })
  );
  if (schema !== undefined && !fs.existsSync(path.join(SPEC_TRACE_DIR, "schema.json"))) {
    fs.writeFileSync(path.join(SPEC_TRACE_DIR, "schema.json"), JSON.stringify(schema));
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
async function loadReader(page: Page) {
  await page.goto(READER_PAGE);
  await page.waitForFunction(() => {
    type Ready = {
      C?: { screen?: { sareas: { area?: { view?: { canvas: { width: number } } } }[] } };
    };
    return (window as unknown as Ready).C?.screen?.sareas.some((s) => s.area?.view?.canvas.width);
  });
}

/** The project that runs the touch specs on a phone, where paint starts its mobile shell. */
export const MOBILE_PROJECT = "Mobile Chrome";

/**
 * Loads one of the app's pages. A recorded test's own page saves what it recorded, loads the page
 * that carries the recorder instead, and records from the moment the app is up. A page whose
 * address names its shell is loaded as it is and not recorded, since the desktop's schema does not
 * describe the touch shell. Any other page the recorder's page does not stand in for is refused.
 */
export async function gotoApp(page: Page, url: string) {
  const rec = recording?.page === page ? recording : undefined;
  if (rec === undefined) {
    const phone = playwrightTest.info().project.name === MOBILE_PROJECT && !url.includes("mobile=");
    await page.goto(phone ? `${url}${url.includes("?") ? "&" : "?"}mobile=1` : url);
    return;
  }
  if (new URL(url).searchParams.has("mobile")) {
    await saveTrace(rec);
    await page.goto(url);
    return;
  }
  if (!MAPPED.includes(url)) {
    throw new Error(
      `a recorded test asked for ${url}, and only ${MAPPED.join(" and ")} can be recorded`
    );
  }
  await saveTrace(rec);
  // reading the model drives the app through states, so it is read on a page of its own
  if (schema === undefined) {
    const reader = await page.context().newPage();
    await loadReader(reader);
    schema = (await reader.evaluate(() => (window as unknown as RecordingWindow).readPaintModel()))
      .schema;
    await reader.close();
  }
  await loadReader(page);
  await page.evaluate(
    (schema) => (window as unknown as RecordingWindow).uxRecorder.start(schema),
    schema
  );
  rec.started = true;
}
