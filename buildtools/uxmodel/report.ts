import { commandLine, quoteArg, type Shell } from "./plan.ts";
import type { Failure } from "./results.ts";
import type { StepRun } from "./run.ts";
import type { StaleView } from "./views.ts";

// Pure: a finished run as the terminal block and as last-run.json

/** Everything the report says about one run. */
export interface RunResult {
  readonly args: readonly string[];
  readonly port: number | null;
  readonly commit: string;
  readonly dirty: boolean;
  readonly ci: boolean;
  readonly update: boolean;
  readonly ms: number;
  readonly exitCode: number;
  readonly steps: readonly StepRun[];
  readonly views: readonly StaleView[];
  /** Files under dist/ or playwright/screenshots/ the run dirtied and the command restored. */
  readonly restored: readonly string[];
  /** Other tracked files the run dirtied, left as they are. */
  readonly changed: readonly string[];
  /** Under --update, the files in the test folders that changed, with their line counts. */
  readonly rewritten: readonly { file: string; added: number; removed: number }[];
  /** A port that still answered after the run, with whatever listens on it. */
  readonly portLeft: { port: number; pids: readonly number[] } | null;
  /** What stopped the run from starting or finishing, with the fix, for exit 3. */
  readonly blocked: string | null;
  readonly logDir: string;
  /** Where the specs copy each fresh view, and where the saved views live, for the messages. */
  readonly viewsOut: string;
  readonly viewsDir: string;
  /** What `git diff` is pointed at after a stale view or an --update. */
  readonly diffDirs: readonly string[];
  /** The JSON file of this run in the log folder, `last-run.json` unless a command has its own. */
  readonly resultFile?: string;
}

/** "2 s", "4 m 08 s". */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} m ${String(s % 60).padStart(2, "0")} s`;
}

/** The words a status is shown as on the terminal. */
const SHOWN = { pass: "ok", fail: "FAIL", skipped: "skipped" } as const;

/** One row of the step table. */
interface Row {
  readonly label: string;
  readonly status: "pass" | "fail" | "skipped";
  readonly ms: number;
  readonly detail: string;
}

const PROJECT_LABEL: Record<string, string> = {
  specs        : "specs",
  record       : "record",
  "trace-run"  : "trace run",
  "touch-specs": "specs",
};

/** A spec the record run fails on that is not the checker's own: its trace is partial. */
export const isRecording = (run: StepRun, f: Failure) =>
  run.step.name === "record" && !/\/uxmodel_[^/]*$/.test(f.file);

/** The rows of one step: one per Playwright project, or one. */
function rows(run: StepRun): Row[] {
  const { step } = run;
  if (run.status === "skipped") {
    return [{ label: step.label, status: "skipped", ms: 0, detail: run.reason }];
  }
  const pw = run.playwright;
  if (step.kind === "playwright" && pw && step.projects) {
    return step.projects.map((project) => {
      const counts = pw.projects.get(project);
      const failed = pw.failures.filter((f) => f.project === project).length;
      const total = counts ? counts.passed + counts.failed + counts.flaky : 0;
      const label =
        step.name === "model" || step.name === "export" || step.name === "check"
          ? step.label
          : `${project === "chromium" ? "desktop" : "touch"} ${PROJECT_LABEL[step.name] ?? step.name} (${project})`;
      const status =
        failed > 0 || (run.status === "fail" && pw.failures.length === 0) ? "fail" : "pass";
      const flaky = counts?.flaky ? `, ${counts.flaky} flaky` : "";
      const detail =
        failed > 0
          ? `${failed} of ${total} tests failed${flaky}`
          : status === "fail"
            ? run.reason
            : `${total} tests${flaky}`;
      return { label, status, ms: pw.projectMs.get(project) ?? run.ms, detail };
    });
  }
  const vt = run.vitest;
  const detail =
    run.status === "fail"
      ? vt?.failures.length
        ? `${vt.counts.failed} of ${vt.counts.passed + vt.counts.failed} tests failed`
        : run.reason
      : vt
        ? `${vt.files} file${vt.files === 1 ? "" : "s"}${run.reason ? `; ${run.reason}` : ""}`
        : run.reason;
  return [{ label: step.label, status: run.status, ms: run.ms, detail }];
}

/** Every failure that is not only a stale view, with the step that found it. */
export function otherFailures(steps: readonly StepRun[]): { run: StepRun; failure: Failure }[] {
  return steps.flatMap((run) =>
    [...(run.playwright?.failures ?? []), ...(run.vitest?.failures ?? [])]
      .filter((f) => f.error !== "")
      .map((failure) => ({ run, failure }))
  );
}

/** The mock-app file snapshots that did not match, as failures. */
function staleSnapshots(steps: readonly StepRun[]): Failure[] {
  return steps.flatMap((run) => (run.vitest?.failures ?? []).filter((f) => f.staleView));
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The command that reruns one failure on its own. */
export function rerunCommand(run: StepRun, f: Failure, shell: Shell, port: number | null): string {
  // these two commands have a command line of their own, so a spec's file and project would mislead
  if (run.step.name === "export" || run.step.name === "check") {
    return `uxmodel ${run.step.name}`;
  }
  if (f.project !== null) {
    const env: Record<string, string> = {};
    if (port !== null) env.PLAYWRIGHT_PORT = String(port);
    for (const key of ["UXMODEL_RECORD_SPECS", "UXMODEL_TRACE_RUN"]) {
      const v = run.step.env[key];
      if (v !== undefined) env[key] = v;
    }
    const where = f.line === null ? f.file : `${f.file}:${f.line}`;
    return commandLine(
      "pnpm",
      ["exec", "playwright", "test", where, `--project=${f.project}`, "--reporter=list"],
      env,
      shell
    );
  }
  const name = f.title === "(the file)" ? [] : ["-t", escapeRegex(f.title)];
  return commandLine("pnpm", ["exec", "vitest", "run", "--root", ".", f.file, ...name], {}, shell);
}

const headline = (r: RunResult) =>
  r.exitCode === 0
    ? "PASS"
    : r.exitCode === 3
      ? "BLOCKED"
      : r.exitCode === 130
        ? "INTERRUPTED"
        : "FAIL";

/** The block printed at the end of a run; its first line always starts `== uxmodel: `. */
export function reportText(r: RunResult, shell: Shell): string {
  const out = [`== uxmodel: ${headline(r)} (${duration(r.ms)}) ==`];
  const table = r.steps.flatMap(rows);
  const width = Math.max(0, ...table.map((row) => row.label.length)) + 2;
  for (const row of table) {
    const time = row.status === "skipped" ? "" : duration(row.ms);
    out.push(
      `${row.label.padEnd(width)}${SHOWN[row.status].padEnd(9)}${time.padEnd(11)}${row.detail}`.trimEnd()
    );
  }
  for (const run of r.steps) {
    if (run.tail?.length) {
      out.push("", `${run.step.label} wrote no report; the last lines of ${run.step.log}:`);
      out.push(...run.tail.map((l) => `  ${l}`));
    }
  }

  const snapshots = staleSnapshots(r.steps);
  if (r.views.length || snapshots.length) {
    out.push("", `Stale views (fresh copies in ${r.viewsOut}/):`);
    const w = Math.max(...r.views.map((v) => v.view.length), 0) + 2;
    for (const v of r.views) {
      const lines = `+${v.added} -${v.removed}`.padEnd(9);
      const counts = v.counts ? `distinct findings by status: ${v.counts}` : "";
      out.push(`  ${v.view.padEnd(w)}${lines}${counts}`.trimEnd());
    }
    for (const f of snapshots) {
      out.push(`  ${f.file}:${f.line ?? ""}  a mock-app file snapshot (${f.title})`);
    }
  }

  const all = otherFailures(r.steps);
  const recording = all.filter(({ run, failure }) => isRecording(run, failure));
  const others = all.filter((x) => !recording.includes(x));
  const silent = r.steps.filter((run) => run.tail?.length);
  const list = (items: typeof all) => {
    for (const { run, failure: f } of items) {
      const where = f.line === null ? f.file : `${f.file}:${f.line}`;
      out.push(`  ${where}${f.project ? ` [${f.project}]` : ""}  ${f.title}`);
      out.push(`    ${f.error}`);
      out.push(`    rerun: ${rerunCommand(run, f, shell, r.port)}`);
    }
  };
  if (recording.length) {
    out.push("", "Failed while recording (their traces are partial):");
    list(recording);
  }
  if (others.length) out.push("", "Other failures:");
  else if (r.steps.length && !silent.length) out.push("", "Other failures: none");
  list(others);

  if (r.restored.length) {
    out.push("", "Restored (the run should not have touched these):");
    out.push(...r.restored.map((p) => `  ${p}`));
  }
  const changed = r.changed.filter((p) => !p.startsWith(`${r.viewsDir}/`));
  if (changed.length) {
    out.push("", "Other tracked files that changed during the run (left as they are):");
    out.push(...changed.map((p) => `  ${p}`));
  }
  if (r.rewritten.length) {
    out.push("", "Rewritten by --update:");
    out.push(...r.rewritten.map((f) => `  ${f.file}  +${f.added} -${f.removed}`));
  }
  if (r.portLeft) {
    const pids = r.portLeft.pids.length ? ` (pid ${r.portLeft.pids.join(", ")})` : "";
    out.push("", `Port ${r.portLeft.port} still answers after the run${pids}.`);
  }

  const next = nextSteps(r, shell, others.length > 0, snapshots.length > 0);
  if (next.length) {
    out.push("", "Next:");
    next.forEach((step, i) => {
      const [first, ...rest] = step;
      out.push(`  ${i + 1}. ${first}`, ...rest.map((l) => `       ${l}`));
    });
  }
  out.push(`Logs: ${r.logDir}/ (${r.resultFile ?? "last-run.json"} has all of this)`);
  return out.join("\n");
}

/** The numbered next steps, each a first line and any commands under it. */
function nextSteps(r: RunResult, shell: Shell, others: boolean, snapshots: boolean): string[][] {
  if (r.blocked) return [[r.blocked]];
  if (r.exitCode === 130) return [["The run was interrupted; run it again for a result."]];
  const steps: string[][] = [];
  for (const run of r.steps.filter((s) => s.tail?.length)) {
    steps.push([`Fix what stopped ${run.step.label}; its log's last lines are above.`]);
  }
  if (others) {
    steps.push([
      "Fix the other failures first, rerunning each with the command under it; regenerating views over a failure hides it.",
    ]);
  }
  if (r.update && r.rewritten.length) {
    steps.push(
      ["Read what changed:", `git diff ${r.diffDirs.join(" ")}`],
      [
        "For each changed line, decide whether you meant it (documentation/uxmodel/running.md, Saved views).",
      ],
      ["Commit the views with the change that caused them, saying why they changed."]
    );
  } else if (r.views.length || snapshots) {
    const diffs = r.views.map((v) =>
      ["git", "diff", "--no-index", v.view, v.fresh].map((a) => quoteArg(a, shell)).join(" ")
    );
    steps.push(["Read what changed:", ...diffs]);
    steps.push([
      "For each changed line, decide whether you meant it (documentation/uxmodel/running.md, Saved views).",
    ]);
    const traces = r.views.some((v) => v.trace) ? " --traces" : "";
    steps.push([
      `If you meant them all: pnpm run uxmodel --update${traces}, then git diff ${r.diffDirs.join(" ")}`,
    ]);
  }
  return steps;
}

/** The run as last-run.json holds it. */
export function reportJSON(r: RunResult, shell: Shell): unknown {
  return {
    args     : r.args,
    port     : r.port,
    commit   : r.commit,
    dirty    : r.dirty,
    ci       : r.ci,
    ms       : r.ms,
    exitCode : r.exitCode,
    blocked  : r.blocked,
    steps: r.steps.map((run) => ({
      name    : run.step.name,
      status  : run.status,
      ms      : run.ms,
      reason  : run.reason,
      log     : run.step.log,
      rows    : rows(run).map(({ label, status, ms, detail }) => ({ label, status, ms, detail })),
      failures: [...(run.playwright?.failures ?? []), ...(run.vitest?.failures ?? [])].map((f) => ({
        ...f,
        rerun: rerunCommand(run, f, shell, r.port),
      })),
      ...(run.tail ? { logTail: run.tail } : {}),
    })),
    views    : r.views,
    restored : r.restored,
    changed  : r.changed,
    rewritten: r.rewritten,
    portLeft : r.portLeft,
  };
}
