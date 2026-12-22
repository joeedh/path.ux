import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseArgs, USAGE, UsageError, type RunOptions } from "./args.ts";
import { changedFiles, dirtyPaths, fileHashes, newlyDirty, restore, RESTORED } from "./git.ts";
import { killCommand, Lock, LockHeld } from "./lock.ts";
import { currentShell, planRun, planText, RUN_DIR, VIEWS_OUT } from "./plan.ts";
import {
  chromiumRefuses,
  findFreePort,
  listeningPids,
  portAnswers,
  portFree,
  servesCheckout,
} from "./port.ts";
import { duration, runSteps, stopChildren, type StepRun } from "./run.ts";

// pnpm run uxmodel: builds paint, runs the UX model checker's specs and unit tests, and reports
// which views changed. documentation/uxmodel/running.md describes it

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The folders whose files a run's -u can rewrite, listed after an --update. */
const TEST_DIRS = ["tests/uxmodel", "tests/uxadapter"];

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

/** Runs the plan under the lock, then restores, and returns the exit code. */
async function run(opts: RunOptions, lock: Lock): Promise<number> {
  const start = Date.now();
  const needsServer = opts.parts.some((p) => p !== "unit") || opts.traces !== "none";
  const { port, ownPort } = needsServer ? await choosePort(opts.port) : { port: 0, ownPort: true };
  if (needsServer) lock.setPort(port);
  const steps = planRun(opts, { root, port, ownPort });

  fs.rmSync(path.join(root, VIEWS_OUT), { recursive: true, force: true });
  fs.mkdirSync(path.join(root, VIEWS_OUT), { recursive: true });
  const dirtyBefore = dirtyPaths(root);
  const hashesBefore = fileHashes(root, TEST_DIRS);
  if (needsServer) say(`serving on port ${port}${ownPort ? "" : " (this checkout's own server)"}`);

  let runs: StepRun[];
  try {
    runs = await runSteps(steps, {
      root,
      verbose: opts.verbose,
      update : opts.update,
      lock,
      interrupted: () => interrupts > 0,
      say,
    });
  } finally {
    const dirty = newlyDirty(dirtyBefore, dirtyPaths(root));
    const restored = dirty.filter((p) => RESTORED.some((r) => p.startsWith(r)));
    restore(root, restored);
    for (const p of restored) say(`restored ${p}`);
    const other = dirty.filter((p) => !restored.includes(p));
    for (const p of other) say(`changed ${p}`);
    if (opts.update) {
      for (const p of changedFiles(hashesBefore, fileHashes(root, TEST_DIRS))) say(`rewrote ${p}`);
    }
  }
  if (needsServer && ownPort && (await portAnswers(port))) {
    const pids = listeningPids(port);
    say(
      `port ${port} still answers after the run${pids.length ? ` (pid ${pids.join(", ")})` : ""}`
    );
  }

  const failed = runs.some((r) => r.status === "fail");
  const buildFailed = runs.some((r) => r.step.kind === "build" && r.status === "fail");
  const code = interrupts > 0 ? 130 : buildFailed ? 3 : failed ? 1 : 0;
  console.log(`== uxmodel: ${code === 0 ? "PASS" : "FAIL"} (${duration(Date.now() - start)}) ==`);
  for (const r of runs) {
    console.log(`${r.step.name.padEnd(14)} ${r.status.padEnd(8)} ${r.reason}`);
  }
  return code;
}

async function main(argv: readonly string[]): Promise<number> {
  let opts: RunOptions;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`uxmodel: ${e.message}\n\n${USAGE}`);
    return 2;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  if (process.env.CI) {
    say("CI is set, so Playwright retries and runs one worker; this is slower");
  }

  if (opts.dryRun) {
    const needsServer = opts.parts.some((p) => p !== "unit") || opts.traces !== "none";
    const port = opts.port ?? (needsServer ? await findFreePort() : null) ?? 0;
    console.log(planText(planRun(opts, { root, port, ownPort: true }), currentShell()));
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

  // a run killed hard leaves Playwright's server behind once Playwright itself has gone
  const left = lock.replaced?.port;
  if (left !== undefined && (await servesCheckout(root, RUN_DIR, left))) {
    const pids = listeningPids(left);
    console.error(
      `uxmodel: an earlier run's server still listens on port ${left}` +
        (pids.length ? `; stop it with ${pids.map(killCommand).join("; ")}, then run again` : "")
    );
    lock.restoreReplaced();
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
    return await run(opts, lock);
  } catch (e) {
    if (!(e instanceof CannotRun)) throw e;
    console.error(`uxmodel: ${e.message}`);
    return 3;
  } finally {
    lock.release();
    process.off("SIGINT", onInterrupt);
  }
}

process.exitCode = await main(process.argv.slice(2));
