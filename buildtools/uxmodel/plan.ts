import path from "node:path";

import type { Part, RunOptions } from "./args.ts";

// Pure: turns RunOptions into the ordered steps of a run, which main.ts runs and --dry-run prints

export const RUN_DIR = "paint/artifacts/uxmodel/run";
export const VIEWS_OUT = "paint/artifacts/uxmodel/views";
export const SPEC_TRACES = "playwright/paint/spec-traces";

export const PLAYWRIGHT = "node_modules/@playwright/test/cli.js";
export const VITEST = "node_modules/vitest/vitest.mjs";
export const ESBUILD = "buildtools/esbuild.mjs";

/** The bundles the specs load; a build must leave both newer than its start. */
export const PAINT_BUNDLES = ["paint/dist/uxmodel.js", "paint/dist/app.js"];

export const DESKTOP_PROJECT = "chromium";
export const TOUCH_PROJECT = "Mobile Chrome";

const spec = (name: string) => `playwright/paint/${name}.spec.ts`;

/** The spec that writes the schema view the notification test reads. */
export const SCHEMA_SPEC = spec("uxmodel_schema");

/** The desktop gate specs, then the fast single-declaration specs that join them. */
export const DESKTOP_SPECS = [
  "uxmodel_schema",
  "uxmodel_snapshots",
  "uxmodel_canrun_reads",
  "uxmodel_requires",
  "uxmodel_claims",
  "uxmodel_presence",
].map(spec);

export const TOUCH_SPECS = ["uxmodel_touch", "uxmodel_touch_sessions", "uxmodel_two_shells"].map(
  spec
);

export const TRACE_RUN_SPEC = spec("uxmodel_trace_run");
export const TOUCH_TRACE_RUN_SPEC = spec("uxmodel_touch_trace_run");

export const UNIT_FILTERS = ["tests/uxmodel", "tests/uxadapter"];
export const NOTIFICATION = "tests/paint/notification.test.ts";

/** The view the notification test reads; it is skipped when the schema spec found it stale. */
export const SCHEMA_VIEW = "tests/uxadapter/views/paint.schema.txt";

/** How a step's results are read. */
export type StepKind = "build" | "playwright" | "vitest";

/** One child process of a run. */
export interface Step {
  readonly name: string;
  /** How the report names the step. */
  readonly label: string;
  readonly kind: StepKind;
  /** The arguments after `node`, the tool's entry file first, relative to the checkout root. */
  readonly args: readonly string[];
  /** What the step adds to the parent's environment. */
  readonly env: Readonly<Record<string, string>>;
  readonly log: string;
  /** The reporter's JSON, for Playwright and vitest steps. */
  readonly json?: string;
  /** Steps that must finish first; a step runs beside any other whose dependencies are done. */
  readonly after: readonly string[];
  /** The Playwright projects it runs, each reported as its own row. */
  readonly projects?: readonly string[];
  /** Skip the step when this view's fresh copy differs from the working tree. */
  readonly skipWhenStale?: string;
  /** A folder emptied before the step starts. */
  readonly emptyFirst?: string;
}

/** What a plan needs beyond the options. */
export interface PlanContext {
  readonly root: string;
  readonly port: number;
  /** Whether the command chose the port, so Playwright must start its own server. */
  readonly ownPort: boolean;
}

const posix = (p: string) => p.split(path.sep).join("/");

const LABELS: Record<string, string> = {
  unit         : "unit (vitest)",
  "trace-run"  : "trace run",
  "touch-specs": "touch specs",
};
const label = (name: string) => LABELS[name] ?? name;

/** The steps of a run, in the order they start. */
export function planRun(opts: RunOptions, ctx: PlanContext): Step[] {
  const has = (p: Part) => opts.parts.includes(p);
  const runDir = RUN_DIR;
  const viewsOut = posix(path.join(ctx.root, VIEWS_OUT));
  const update: Record<string, string> = opts.update ? { UPDATE_VIEWS: "1" } : {};
  const steps: Step[] = [];

  const playwrightEnv = (name: string): Record<string, string> => ({
    PLAYWRIGHT_PORT: String(ctx.port),
    ...(ctx.ownPort ? { UXMODEL_OWN_PORT: "1" } : {}),
    PLAYWRIGHT_HTML_OPEN       : "never",
    PLAYWRIGHT_JSON_OUTPUT_FILE: `${runDir}/${name}.json`,
    UXMODEL_VIEWS_OUT          : viewsOut,
    ...update,
  });
  const playwright = (
    name: string,
    files: readonly string[],
    projects: readonly string[],
    after: readonly string[],
    env: Record<string, string> = {}
  ): Step => ({
    name,
    label: label(name),
    kind : "playwright",
    args: [
      PLAYWRIGHT,
      "test",
      ...files,
      ...projects.map((p) => `--project=${p}`),
      "--reporter=list,json",
      `--output=${runDir}/${name}-results`,
    ],
    env  : { ...playwrightEnv(name), ...env },
    log  : `${runDir}/${name}.log`,
    json : `${runDir}/${name}.json`,
    after,
    projects,
  });
  const vitest = (
    name: string,
    files: readonly string[],
    after: readonly string[],
    extra: Partial<Step> = {}
  ): Step => ({
    name,
    label: label(name),
    kind : "vitest",
    args: [
      VITEST,
      "run",
      "--root",
      posix(ctx.root),
      ...files,
      "--includeTaskLocation",
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${runDir}/${name}.json`,
      ...(opts.update ? ["-u"] : []),
    ],
    env  : { UXMODEL_VIEWS_OUT: viewsOut, ...update },
    log  : `${runDir}/${name}.log`,
    json : `${runDir}/${name}.json`,
    after,
    ...extra,
  });

  const needsBuild = has("desktop") || has("touch") || opts.traces !== "none";
  if (needsBuild) {
    steps.push({
      name : "build",
      label: "build",
      kind : "build",
      args : [ESBUILD, "--paint"],
      env  : {},
      log  : `${runDir}/build.log`,
      after: [],
    });
  }
  const afterBuild = needsBuild ? ["build"] : [];

  const files = [...(has("desktop") ? DESKTOP_SPECS : []), ...(has("touch") ? TOUCH_SPECS : [])];
  const projects = [
    ...(has("desktop") ? [DESKTOP_PROJECT] : []),
    ...(has("touch") ? [TOUCH_PROJECT] : []),
  ];
  if (opts.traces !== "none") return [...steps, ...traceSteps(opts, playwright, vitest)];
  if (files.length > 0) {
    steps.push(playwright("specs", files, projects, afterBuild));
  }
  const specs = steps.some((s) => s.name === "specs") ? ["specs"] : [];

  if (has("unit")) {
    steps.push(vitest("unit", UNIT_FILTERS, opts.serial ? [...afterBuild, ...specs] : afterBuild));
  }
  if (has("desktop") || has("unit")) {
    // after Playwright, whose schema spec writes what it reads; with no specs, after the unit step
    const before = specs.length ? specs : has("unit") ? ["unit"] : afterBuild;
    steps.push(vitest("notification", [NOTIFICATION], before, { skipWhenStale: SCHEMA_VIEW }));
  }
  return steps;
}

/**
 * The steps after the build under --traces: the unit tests, then the record run over every paint
 * spec, which also holds the gate views, then the rule run over what it recorded.
 */
function traceSteps(
  opts: RunOptions,
  playwright: (
    name: string,
    files: readonly string[],
    projects: readonly string[],
    after: readonly string[],
    env?: Record<string, string>
  ) => Step,
  vitest: (
    name: string,
    files: readonly string[],
    after: readonly string[],
    extra?: Partial<Step>
  ) => Step
): Step[] {
  const all = opts.traces === "all";
  const projects = all ? [DESKTOP_PROJECT, TOUCH_PROJECT] : [DESKTOP_PROJECT];
  const record = {
    ...playwright("record", ["playwright/paint"], projects, ["unit"], {
      UXMODEL_RECORD_SPECS: "1",
    }),
    emptyFirst: SPEC_TRACES,
  };
  const traceRun = playwright(
    "trace-run",
    [TRACE_RUN_SPEC, ...(all ? [TOUCH_TRACE_RUN_SPEC] : [])],
    projects,
    ["record"],
    { UXMODEL_TRACE_RUN: "1" }
  );
  const steps = [vitest("unit", UNIT_FILTERS, ["build"]), record, traceRun];
  // the phone pair records the touch gate specs too; the desktop pair leaves them to their own run
  if (!all) steps.push(playwright("touch-specs", TOUCH_SPECS, [TOUCH_PROJECT], ["trace-run"]));
  steps.push(vitest("notification", [NOTIFICATION], ["record"], { skipWhenStale: SCHEMA_VIEW }));
  return steps;
}

/** The shell a printed command is for. */
export type Shell = "bash" | "powershell";

/** Git Bash sets MSYSTEM; on Windows without it the shell is taken to be PowerShell. */
export function currentShell(
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env
): Shell {
  return platform === "win32" && !env.MSYSTEM ? "powershell" : "bash";
}

/** Quotes one argument for the shell when it needs it. */
export function quoteArg(arg: string, shell: Shell): string {
  if (/^[\w@%+=:,./\\-]+$/.test(arg)) return arg;
  return shell === "powershell"
    ? `'${arg.replace(/'/g, "''")}'`
    : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** A command line with its environment in front, in the shell's own form. */
export function commandLine(
  program: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  shell: Shell
): string {
  const cmd = [program, ...args].map((a) => quoteArg(a, shell)).join(" ");
  const vars = Object.entries(env);
  if (vars.length === 0) return cmd;
  if (shell === "powershell") {
    const sets = vars.map(([k, v]) => `$env:${k}=${quoteArg(v, shell)}`).join("; ");
    return `${sets}; ${cmd}`;
  }
  return `${vars.map(([k, v]) => `${k}=${quoteArg(v, shell)}`).join(" ")} ${cmd}`;
}

/** The --dry-run text: each step, what it waits for, and its command. */
export function planText(steps: readonly Step[], shell: Shell): string {
  const lines: string[] = [];
  for (const step of steps) {
    const after = step.after.length ? ` (after ${step.after.join(", ")})` : "";
    const skip = step.skipWhenStale ? `; skipped if ${step.skipWhenStale} is stale` : "";
    lines.push(`${step.name}${after}${skip}`);
    lines.push(`  ${commandLine("node", step.args, step.env, shell)}`);
  }
  return lines.join("\n");
}
