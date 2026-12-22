import path from "node:path";

// Reading Playwright's and vitest's JSON reports into the counts and failures a report shows.
// Only the fields read here are typed; JSON.parse's result is narrowed field by field

/** One failed test, with what a rerun needs. */
export interface Failure {
  /** The file, relative to the checkout root, with forward slashes. */
  readonly file: string;
  readonly line: number | null;
  /** The Playwright project, or null for vitest. */
  readonly project: string | null;
  readonly title: string;
  /** The first line of the error, colour codes removed. */
  readonly error: string;
  /** Whether it is a saved view that went stale (a view message, or a vitest file snapshot). */
  readonly staleView: boolean;
}

/** The counts of one Playwright project or one vitest run. */
export interface Counts {
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
}

/** What a Playwright report says, per project. */
export interface PlaywrightResult {
  readonly projects: ReadonlyMap<string, Counts>;
  readonly failures: readonly Failure[];
  /** Errors outside any test, such as a config error or a failed global setup. */
  readonly errors: readonly string[];
}

/** What a vitest report says. */
export interface VitestResult {
  readonly files: number;
  readonly counts: Counts;
  readonly failures: readonly Failure[];
  /** File snapshots that did not match, from `snapshot.filesUnmatched`. */
  readonly snapshotsUnmatched: number;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;

/** The first non-empty line of an error message, without colour codes. */
export function firstLine(message: string): string {
  return (
    message
      .replace(ANSI, "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l !== "") ?? ""
  );
}

const STALE = /is stale; rerun with UPDATE_VIEWS=1|Snapshot .* mismatched|toMatchFileSnapshot/;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

const empty = (): Counts => ({ passed: 0, failed: 0, skipped: 0, flaky: 0 });

/** Reads Playwright's json reporter; `testDir` is where its paths start, relative to the root. */
export function readPlaywright(text: string, testDir = "playwright"): PlaywrightResult {
  const report = obj(JSON.parse(text) as unknown);
  const projects = new Map<string, Counts>();
  const failures: Failure[] = [];

  const visit = (suite: Json, titles: string[]) => {
    const here =
      suite.title && !str(suite.title).endsWith(".ts") ? [...titles, str(suite.title)] : titles;
    for (const spec of arr(suite.specs).map(obj)) {
      for (const t of arr(spec.tests).map(obj)) {
        const project = str(t.projectName);
        const counts = projects.get(project) ?? empty();
        projects.set(project, counts);
        const status = str(t.status);
        if (status === "expected") counts.passed++;
        else if (status === "skipped") counts.skipped++;
        else if (status === "flaky") counts.flaky++;
        else {
          counts.failed++;
          const results = arr(t.results).map(obj);
          const last = results[results.length - 1] ?? {};
          const messages = arr(last.errors).map((e) => str(obj(e).message));
          const message = messages[0] ?? str(obj(last.error).message);
          failures.push({
            file: `${testDir}/${str(spec.file).replace(/\\/g, "/")}`,
            line: num(spec.line),
            project,
            title    : [...here, str(spec.title)].join(" > "),
            error    : firstLine(message) || status,
            staleView: messages.some((m) => STALE.test(m)),
          });
        }
      }
    }
    for (const child of arr(suite.suites).map(obj)) visit(child, here);
  };
  for (const suite of arr(report.suites).map(obj)) visit(suite, []);
  const errors = arr(report.errors).map((e) => firstLine(str(obj(e).message)));
  return { projects, failures, errors };
}

/** Reads vitest's json reporter; its file names are absolute, and are made relative to `root`. */
export function readVitest(text: string, root: string): VitestResult {
  const report = obj(JSON.parse(text) as unknown);
  const counts = empty();
  const failures: Failure[] = [];
  const results = arr(report.testResults).map(obj);
  for (const file of results) {
    const rel = path.relative(root, str(file.name)).replace(/\\/g, "/");
    const tests = arr(file.assertionResults).map(obj);
    for (const t of tests) {
      const status = str(t.status);
      if (status === "passed") counts.passed++;
      else if (status === "failed") {
        counts.failed++;
        const messages = arr(t.failureMessages).map(str);
        failures.push({
          file     : rel,
          line     : num(obj(t.location).line),
          project  : null,
          title    : str(t.fullName) || str(t.title),
          error    : firstLine(messages[0] ?? "") || "failed",
          staleView: messages.some((m) => STALE.test(m)),
        });
      } else counts.skipped++;
    }
    // a file that failed to load has no tests, only a message
    if (str(file.status) === "failed" && tests.every((t) => str(t.status) !== "failed")) {
      counts.failed++;
      failures.push({
        file     : rel,
        line     : null,
        project  : null,
        title    : "(the file)",
        error    : firstLine(str(file.message)) || "failed to run",
        staleView: false,
      });
    }
  }
  return {
    files: results.length,
    counts,
    failures,
    snapshotsUnmatched: num(obj(report.snapshot).filesUnmatched) ?? 0,
  };
}
