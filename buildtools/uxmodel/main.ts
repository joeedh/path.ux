import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseArgs, USAGE, UsageError } from "./args.ts";
import { Lock, LockHeld } from "./lock.ts";
import { currentShell, planRun, planText, RUN_DIR } from "./plan.ts";
import { findFreePort, portFree, servesCheckout } from "./port.ts";

// pnpm run uxmodel: builds paint, runs the UX model checker's specs and unit tests, and reports
// which views changed. documentation/uxmodel/running.md describes it

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** A run that cannot start, with the one fix to print. */
class CannotRun extends Error {}

/** Chooses the port: a free one from 5060, or the named one if free or this checkout's own. */
async function choosePort(named: number | null): Promise<{ port: number; ownPort: boolean }> {
  if (named === null) {
    const port = await findFreePort();
    if (port === null) throw new CannotRun("no free port from 5060 to 5159; pass --port <n>");
    return { port, ownPort: true };
  }
  if (await portFree(named)) return { port: named, ownPort: true };
  if (await servesCheckout(root, RUN_DIR, named)) return { port: named, ownPort: false };
  throw new CannotRun(
    `port ${named} is served by another checkout or program; pass a different --port or leave it out`
  );
}

async function main(argv: readonly string[]): Promise<number> {
  let opts;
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
    console.warn("uxmodel: CI is set, so Playwright retries and runs one worker; this is slower");
  }

  const needsServer = opts.parts.some((p) => p !== "unit") || opts.traces !== "none";
  if (opts.dryRun) {
    const port = opts.port ?? (needsServer ? await findFreePort() : null) ?? 0;
    const steps = planRun(opts, { root, port, ownPort: true });
    console.log(planText(steps, currentShell()));
    return 0;
  }

  fs.mkdirSync(path.join(root, RUN_DIR), { recursive: true });
  let lock: Lock;
  try {
    lock = Lock.acquire(path.join(root, RUN_DIR, "lock"), (msg) => console.warn(`uxmodel: ${msg}`));
  } catch (e) {
    if (!(e instanceof LockHeld)) throw e;
    console.error(`uxmodel: ${e.message}`);
    return 3;
  }
  try {
    const { port, ownPort } = needsServer
      ? await choosePort(opts.port)
      : { port: 0, ownPort: true };
    const steps = planRun(opts, { root, port, ownPort });
    console.log(planText(steps, currentShell()));
    console.error("uxmodel: running the steps is not wired yet");
    return 3;
  } catch (e) {
    if (!(e instanceof CannotRun)) throw e;
    console.error(`uxmodel: ${e.message}`);
    return 3;
  } finally {
    lock.release();
  }
}

process.exitCode = await main(process.argv.slice(2));
