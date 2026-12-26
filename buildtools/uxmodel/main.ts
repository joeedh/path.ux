import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import config from "../../uxmodel.config.ts";
import { parseArgs, usage, UsageError, type RunOptions } from "./args.ts";
import { runDir, viewsOut } from "./config.ts";
import {
  changedFiles,
  dirtyPaths,
  fileHashes,
  headCommit,
  lineCounts,
  newlyDirty,
  restore,
} from "./git.ts";
import { killCommand, Lock, LockHeld } from "./lock.ts";
import { currentShell, planRun, planText } from "./plan.ts";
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
import { staleViews } from "./views.ts";

// pnpm run uxmodel: builds the app, runs the UX model checker's specs and unit tests, and reports
// which views changed. documentation/uxmodel/running.md describes it

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RUN_DIR = runDir(config);
const VIEWS_OUT = viewsOut(config);

/** A run that cannot start, with the one fix to print. */
class CannotRun extends Error {}

/** Chooses the port: a free one from 5070, or the named one if free or this checkout's own. */
async function choosePort(named: number | null): Promise<{ port: number; ownPort: boolean }> {
  if (named === null) {
    const port = await findFreePort();
    if (port === null) throw new CannotRun("no free port from 5070 to 5169; pass --port <n>");
    return { port, ownPort: true };
  }
  if (chromiumRefuses(named)) {
    throw new CannotRun(`Chromium refuses to load pages from port ${named}; pass another --port`);
  }
  if (await portFree(named)) return { port: named, ownPort: true };
  if (await servesCheckout(root, RUN_DIR, named)) return { port: named, ownPort: false };
  throw new CannotRun(
    `port ${named} is served by another checkout or program; pass a different --port or leave it out`
  );
}

let interrupts = 0;
const say = (line: string) => console.log(`uxmodel: ${line}`);

/** What stops a run killed hard from being followed: the server it left on its port. */
async function leftServer(lock: Lock): Promise<string | null> {
  const left = lock.replaced?.port;
  if (left === undefined || !(await servesCheckout(root, RUN_DIR, left))) return null;
  const pids = listeningPids(left);
  const fix = pids.length ? `; stop it with ${pids.map(killCommand).join("; ")}` : "";
  return `An earlier run's server still listens on port ${left}${fix}, then run again.`;
}

/** Runs the plan under the lock, restores, reports, and returns the exit code. */
async function run(opts: RunOptions, lock: Lock, argv: readonly string[]): Promise<number> {
  const start = Date.now();
  const needsServer = opts.parts.some((p) => p !== "unit") || opts.traces !== "none";
  const dirtyBefore = dirtyPaths(root);
  const hashesBefore = fileHashes(root, config.testDirs);
  let port: number | null = null;
  let ownPort = true;
  let blocked = await leftServer(lock);
  if (blocked) lock.restoreReplaced();

  let runs: StepRun[] = [];
  let restored: string[] = [];
  let changed: string[] = [];
  if (!blocked && needsServer) {
    try {
      const chosen = await choosePort(opts.port);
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
    const steps = planRun(opts, { config, root, port: port ?? 0, ownPort });
    fs.rmSync(path.join(root, VIEWS_OUT), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, VIEWS_OUT), { recursive: true });
    try {
      runs = await runSteps(steps, {
        config,
        root,
        verbose: opts.verbose,
        update : opts.update,
        lock,
        interrupted: () => interrupts > 0,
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
  const exitCode = interrupts > 0 ? 130 : blocked ? 3 : failed ? 1 : 0;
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

async function main(argv: readonly string[]): Promise<number> {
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

  if (opts.dryRun) {
    const needsServer = opts.parts.some((p) => p !== "unit") || opts.traces !== "none";
    const port = opts.port ?? (needsServer ? await findFreePort() : null) ?? 0;
    console.log(planText(planRun(opts, { config, root, port, ownPort: true }), currentShell()));
    return 0;
  }

  fs.mkdirSync(path.join(root, RUN_DIR), { recursive: true });
  let lock: Lock;
  try {
    lock = Lock.acquire(path.join(root, RUN_DIR, "lock"), (msg) => say(msg));
  } catch (e) {
    if (!(e instanceof LockHeld)) throw e;
    console.error(`uxmodel: ${e.message}`);
    return 3;
  }

  // Ctrl-C reaches the children on Windows by itself; elsewhere they are in their own group
  const onInterrupt = () => {
    interrupts++;
    if (interrupts === 1) {
      say("interrupted; waiting up to 10 s for the children (Ctrl-C again to stop them now)");
      void stopChildren(10_000, () => interrupts > 1);
    }
  };
  process.on("SIGINT", onInterrupt);
  try {
    return await run(opts, lock, argv);
  } finally {
    lock.release();
    process.off("SIGINT", onInterrupt);
  }
}

process.exitCode = await main(process.argv.slice(2));
