import fs from "node:fs";
import path from "node:path";

import { parseArgs, usage, UsageError, type RunOptions } from "./args.ts";
import { NoTraceRun, runDir, viewsOut, type UxModelConfig } from "./config.ts";
import {
  changedFiles,
  dirtyPaths,
  fileHashes,
  headCommit,
  insideRepo,
  lineCounts,
  newlyDirty,
  restore,
} from "./git.ts";
import { killCommand, Lock, LockHeld } from "./lock.ts";
import { currentShell, libraryModelConfig, planRun, planText, type Step } from "./plan.ts";
import {
  chromiumRefuses,
  findFreePort,
  listeningPids,
  portAnswers,
  portFree,
  servesCheckout,
} from "./port.ts";
import { reportJSON, reportText, type RunResult } from "./report.ts";
import { runSteps, stopChildren, type StepRun } from "./run.ts";
import { findTool, missingToolMessage, type ToolName, type Tools } from "./tools.ts";
import { staleViews } from "./views.ts";

// pnpm run uxmodel: builds the app, runs the UX model checker's specs and unit tests, and reports
// which views changed. documentation/uxmodel/running.md describes it

/** The app a run checks: its config, and the absolute root every path in it is relative to. */
export interface CliEnv {
  readonly config: UxModelConfig;
  readonly root: string;
}

/** A run that cannot start, with the one fix to print. */
export class CannotRun extends Error {}

export const say = (line: string) => console.log(`uxmodel: ${line}`);

const needsServer = (opts: RunOptions) =>
  opts.parts.some((p) => p === "desktop" || p === "touch") || opts.traces !== "none";

/** The tools a plan starts, by the kind of its steps. */
export function toolsUsed(steps: readonly Step[]): ToolName[] {
  const kinds = new Set(steps.map((s) => s.kind));
  return [
    ...(kinds.has("playwright") ? (["playwright"] as const) : []),
    ...(kinds.has("vitest") ? (["vitest"] as const) : []),
  ];
}

/** Chooses the port: a free one from 5070, or the named one if free or this checkout's own. */
export async function choosePort(
  { config, root }: CliEnv,
  named: number | null
): Promise<{ port: number; ownPort: boolean }> {
  if (named === null) {
    const port = await findFreePort();
    if (port === null) throw new CannotRun("no free port from 5070 to 5169; pass --port <n>");
    return { port, ownPort: true };
  }
  if (chromiumRefuses(named)) {
    throw new CannotRun(`Chromium refuses to load pages from port ${named}; pass another --port`);
  }
  if (await portFree(named)) return { port: named, ownPort: true };
  if (await servesCheckout(root, runDir(config), named)) return { port: named, ownPort: false };
  throw new CannotRun(
    `port ${named} is served by another checkout or program; pass a different --port or leave it out`
  );
}

/** What stops a run killed hard from being followed: the server it left on its port. */
export async function leftServer({ config, root }: CliEnv, lock: Lock): Promise<string | null> {
  const left = lock.replaced?.port;
  if (left === undefined || !(await servesCheckout(root, runDir(config), left))) return null;
  const pids = listeningPids(left);
  const fix = pids.length ? `; stop it with ${pids.map(killCommand).join("; ")}` : "";
  return `An earlier run's server still listens on port ${left}${fix}, then run again.`;
}

/** Runs the plan under the lock, restores, reports, and returns the exit code. */
async function run(
  env: CliEnv,
  opts: RunOptions,
  lock: Lock,
  argv: readonly string[],
  tools: Tools,
  interrupted: () => boolean
): Promise<number> {
  const { config, root } = env;
  const RUN_DIR = runDir(config);
  const VIEWS_OUT = viewsOut(config);
  const start = Date.now();
  const dirtyBefore = dirtyPaths(root);
  const hashesBefore = fileHashes(root, config.testDirs);
  let port: number | null = null;
  let ownPort = true;
  let blocked = await leftServer(env, lock);
  if (blocked) lock.restoreReplaced();

  let runs: StepRun[] = [];
  let restored: string[] = [];
  let changed: string[] = [];
  if (!blocked && needsServer(opts)) {
    try {
      const chosen = await choosePort(env, opts.port);
      port = chosen.port;
      ownPort = chosen.ownPort;
      lock.setPort(port);
      say(`serving on port ${port}${chosen.ownPort ? "" : " (this checkout's own server)"}`);
    } catch (e) {
      if (!(e instanceof CannotRun)) throw e;
      blocked = `${e.message}.`;
    }
  }
  if (!blocked) {
    const steps = planRun(opts, {
      config,
      tools,
      root,
      port: port ?? 0,
      ownPort,
      modelConfig: libraryModelConfig(root),
    });
    fs.rmSync(path.join(root, VIEWS_OUT), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, VIEWS_OUT), { recursive: true });
    try {
      runs = await runSteps(steps, {
        config,
        root,
        verbose: opts.verbose,
        update : opts.update,
        lock,
        interrupted,
        say,
      });
    } finally {
      const dirty = newlyDirty(dirtyBefore, dirtyPaths(root));
      restored = dirty.filter((p) => config.restore.some((r) => p.startsWith(r)));
      restore(root, restored);
      changed = dirty.filter((p) => !restored.includes(p));
    }
    const build = runs.find((r) => r.step.kind === "build" && r.status === "fail");
    if (build) blocked = `The build failed (${build.reason}); read ${build.step.log}.`;
  }

  const portLeft =
    port !== null && ownPort && !blocked && (await portAnswers(port))
      ? { port, pids: listeningPids(port) }
      : null;
  const views = staleViews(root, VIEWS_OUT, config);
  const failed = runs.some((r) => r.status === "fail") || views.length > 0;
  const exitCode = interrupted() ? 130 : blocked ? 3 : failed ? 1 : 0;
  const result: RunResult = {
    args: argv,
    port,
    commit: headCommit(root),
    dirty : dirtyBefore.size > 0,
    ci    : Boolean(process.env.CI),
    update: opts.update,
    ms    : Date.now() - start,
    exitCode,
    steps: runs,
    views,
    restored,
    changed,
    rewritten: opts.update
      ? lineCounts(root, changedFiles(hashesBefore, fileHashes(root, config.testDirs)))
      : [],
    portLeft,
    blocked,
    logDir  : RUN_DIR,
    viewsOut: VIEWS_OUT,
    viewsDir: config.viewsDir,
    diffDirs: config.diffDirs,
  };
  const shell = currentShell();
  console.log(reportText(result, shell));
  fs.writeFileSync(
    path.join(root, RUN_DIR, "last-run.json"),
    JSON.stringify(reportJSON(result, shell), null, 1) + "\n"
  );
  return exitCode;
}

/** Runs pnpm run uxmodel for the app `env` names, and returns the exit code. */
export async function runCli(argv: readonly string[], env: CliEnv): Promise<number> {
  const { config, root } = env;
  let opts: RunOptions;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`uxmodel: ${e.message}\n\n${usage(config.name)}`);
    return 2;
  }
  if (opts.help) {
    console.log(usage(config.name));
    return 0;
  }
  if (process.env.CI) {
    say("CI is set, so Playwright retries and runs one worker; this is slower");
  }

  // the plan with no port, to see what the config offers before anything starts
  let probe: Step[];
  try {
    probe = planRun(opts, {
      config,
      root,
      port       : 0,
      ownPort    : true,
      modelConfig: libraryModelConfig(root),
    });
  } catch (e) {
    if (!(e instanceof NoTraceRun)) throw e;
    console.error(`uxmodel: ${e.message}\n\n${usage(config.name)}`);
    return 2;
  }
  if (probe.length === 0) {
    say(`nothing to run: the ${config.name} config has no ${opts.parts.join(" or ")} part`);
    return 0;
  }

  // Playwright and vitest are the app's own, found in its node_modules or a parent's
  const found: Partial<Tools> = {};
  const lacking: string[] = [];
  for (const name of toolsUsed(probe)) {
    const tool = findTool(root, name);
    if ("found" in tool) found[name] = tool.found;
    else lacking.push(missingToolMessage(root, name, tool.looked));
  }
  const tools: Tools = {
    playwright: found.playwright ?? "node_modules/@playwright/test/cli.js",
    vitest    : found.vitest ?? "node_modules/vitest/vitest.mjs",
  };

  if (opts.dryRun) {
    const port = opts.port ?? (needsServer(opts) ? await findFreePort() : null) ?? 0;
    console.log(
      planText(
        planRun(opts, {
          config,
          tools,
          root,
          port,
          ownPort    : true,
          modelConfig: libraryModelConfig(root),
        }),
        currentShell()
      )
    );
    return 0;
  }
  if (lacking.length > 0) {
    for (const message of lacking) console.error(`uxmodel: ${message}`);
    return 3;
  }

  if (!insideRepo(root)) {
    console.error(
      `uxmodel: ${root} is not inside a git repository; a run uses git to tell what it changed`
    );
    return 3;
  }

  fs.mkdirSync(path.join(root, runDir(config)), { recursive: true });
  let lock: Lock;
  try {
    lock = Lock.acquire(path.join(root, runDir(config), "lock"), (msg) => say(msg));
  } catch (e) {
    if (!(e instanceof LockHeld)) throw e;
    console.error(`uxmodel: ${e.message}`);
    return 3;
  }

  // Ctrl-C reaches the children on Windows by itself; elsewhere they are in their own group
  let interrupts = 0;
  const onInterrupt = () => {
    interrupts++;
    if (interrupts === 1) {
      say("interrupted; waiting up to 10 s for the children (Ctrl-C again to stop them now)");
      void stopChildren(10_000, () => interrupts > 1);
    }
  };
  process.on("SIGINT", onInterrupt);
  try {
    return await run(env, opts, lock, argv, tools, () => interrupts > 0);
  } finally {
    lock.release();
    process.off("SIGINT", onInterrupt);
  }
}
