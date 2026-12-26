import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Part, RunOptions } from "./args.ts";
import { runDir, traceSettings, viewsOut, type UxModelConfig } from "./config.ts";

// Pure: turns RunOptions into the ordered steps of a run, which main.ts runs and --dry-run prints

// where each tool is unless the context says otherwise, relative to the root
const DEFAULT_TOOLS = {
  playwright: "node_modules/@playwright/test/cli.js",
  vitest    : "node_modules/vitest/vitest.mjs",
};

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
  /** The app the run checks. */
  readonly config: UxModelConfig;
  /** Where the runner found Playwright and vitest, relative to the root. */
  readonly tools?: { readonly playwright: string; readonly vitest: string };
  readonly root: string;
  readonly port: number;
  /** Whether the command chose the port, so Playwright must start its own server. */
  readonly ownPort: boolean;
  /** The static model check's Playwright config, relative to the root. */
  readonly modelConfig?: string;
}

/** Where path.ux's own static model check lives, relative to an app's root. */
export function libraryModelConfig(root: string): string {
  const file = fileURLToPath(new URL("../../playwright/uxmodel/model.config.ts", import.meta.url));
  return path.relative(root, file).split(path.sep).join("/");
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
  const cfg = ctx.config;
  const tools = ctx.tools ?? DEFAULT_TOOLS;
  const has = (p: Part) => opts.parts.includes(p);
  const logs = runDir(cfg);
  const viewsAt = posix(path.join(ctx.root, viewsOut(cfg)));
  const update: Record<string, string> = opts.update ? { UPDATE_VIEWS: "1" } : {};
  const steps: Step[] = [];

  const playwrightEnv = (name: string): Record<string, string> => ({
    PLAYWRIGHT_PORT: String(ctx.port),
    ...(ctx.ownPort ? { UXMODEL_OWN_PORT: "1" } : {}),
    PLAYWRIGHT_HTML_OPEN       : "never",
    PLAYWRIGHT_JSON_OUTPUT_FILE: `${logs}/${name}.json`,
    UXMODEL_VIEWS_OUT          : viewsAt,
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
      tools.playwright,
      "test",
      ...files,
      ...projects.map((p) => `--project=${p}`),
      "--reporter=list,json",
      `--output=${logs}/${name}-results`,
    ],
    env  : { ...playwrightEnv(name), ...env },
    log  : `${logs}/${name}.log`,
    json : `${logs}/${name}.json`,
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
      tools.vitest,
      "run",
      "--root",
      posix(ctx.root),
      ...files,
      "--includeTaskLocation",
      "--reporter=default",
      "--reporter=json",
      `--outputFile.json=${logs}/${name}.json`,
      ...(opts.update ? ["-u"] : []),
    ],
    env  : { UXMODEL_VIEWS_OUT: viewsAt, ...update },
    log  : `${logs}/${name}.log`,
    json : `${logs}/${name}.json`,
    after,
    ...extra,
  });

  if (has("model") && cfg.model !== undefined) {
    steps.push({
      name    : "model",
      label   : "model (static)",
      kind    : "playwright",
      args: [
        tools.playwright,
        "test",
        "--config",
        ctx.modelConfig ?? "playwright/uxmodel/model.config.ts",
        "--project=model",
        "--reporter=list,json",
        `--output=${logs}/model-results`,
      ],
      env: {
        PLAYWRIGHT_HTML_OPEN       : "never",
        PLAYWRIGHT_JSON_OUTPUT_FILE: `${logs}/model.json`,
        UXMODEL_ROOT               : posix(ctx.root),
        UXMODEL_NAME               : cfg.name,
        UXMODEL_MODEL              : cfg.model,
        ...(cfg.rules === undefined ? {} : { UXMODEL_RULES: cfg.rules }),
      },
      log     : `${logs}/model.log`,
      json    : `${logs}/model.json`,
      after   : [],
      projects: ["model"],
    });
  }
  const touchSpecs = cfg.projects.touch === undefined ? [] : (cfg.specs.touch ?? []);
  const files = [...(has("desktop") ? cfg.specs.desktop : []), ...(has("touch") ? touchSpecs : [])];
  const projects = [
    ...(has("desktop") && cfg.specs.desktop.length > 0 ? [cfg.projects.desktop] : []),
    ...(has("touch") && touchSpecs.length > 0 && cfg.projects.touch !== undefined
      ? [cfg.projects.touch]
      : []),
  ];
  const needsBuild = files.length > 0 || opts.traces !== "none";
  if (needsBuild) {
    steps.push({
      name : "build",
      label: "build",
      kind : "build",
      args : [...cfg.build.args],
      env  : {},
      log  : `${logs}/build.log`,
      after: [],
    });
  }
  const afterBuild = needsBuild ? ["build"] : [];

  if (opts.traces !== "none") return [...steps, ...traceSteps(cfg, opts, playwright, vitest)];
  if (files.length > 0) {
    steps.push(playwright("specs", files, projects, afterBuild));
  }
  const specs = steps.some((s) => s.name === "specs") ? ["specs"] : [];

  if (has("unit") && cfg.unit.filters.length > 0) {
    steps.push(
      vitest("unit", cfg.unit.filters, opts.serial ? [...afterBuild, ...specs] : afterBuild)
    );
  }
  const notification = cfg.unit.notification;
  if (notification && (has("desktop") || has("unit"))) {
    // after Playwright, whose schema spec writes what it reads; with no specs, after the unit step
    const before = specs.length
      ? specs
      : steps.some((s) => s.name === "unit")
        ? ["unit"]
        : afterBuild;
    steps.push(
      vitest("notification", [notification.test], before, {
        skipWhenStale: notification.schemaView,
      })
    );
  }
  return steps;
}

/**
 * The steps after the build under --traces: the unit tests, then the record run over every paint
 * spec, which also holds the gate views, then the rule run over what it recorded.
 */
function traceSteps(
  cfg: UxModelConfig,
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
  const trace = traceSettings(cfg, all);
  const touch = cfg.projects.touch;
  const projects =
    all && touch !== undefined ? [cfg.projects.desktop, touch] : [cfg.projects.desktop];
  const unit = cfg.unit.filters.length > 0 ? [vitest("unit", cfg.unit.filters, ["build"])] : [];
  const record = {
    ...playwright("record", [trace.recordDir], projects, unit.length ? ["unit"] : ["build"], {
      UXMODEL_RECORD_SPECS: "1",
    }),
    emptyFirst: trace.specTraces,
  };
  const traceRun = playwright(
    "trace-run",
    [trace.traceRun, ...(all && trace.touchTraceRun ? [trace.touchTraceRun] : [])],
    projects,
    ["record"],
    { UXMODEL_TRACE_RUN: "1" }
  );
  const steps = [...unit, record, traceRun];
  // the phone pair records the touch gate specs too; the desktop pair leaves them to their own run
  const touchSpecs = cfg.specs.touch ?? [];
  if (!all && touch !== undefined && touchSpecs.length > 0) {
    steps.push(playwright("touch-specs", touchSpecs, [touch], ["trace-run"]));
  }
  const notification = cfg.unit.notification;
  if (notification) {
    steps.push(
      vitest("notification", [notification.test], ["record"], {
        skipWhenStale: notification.schemaView,
      })
    );
  }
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
