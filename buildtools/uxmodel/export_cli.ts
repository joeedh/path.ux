import fs from "node:fs";
import path from "node:path";

import { newestSource } from "./build_guard.ts";
import { CannotRun, choosePort, leftServer, say, type CliEnv } from "./cli.ts";
import { exportFileOf, NoReader, runDir } from "./config.ts";
import { BadExport, parseExport } from "./exportfile.ts";
import { checkUsage, exportUsage, parseCheckArgs, parseExportArgs } from "./export_args.ts";
import { dirtyPaths, headCommit, insideRepo, newlyDirty, restore } from "./git.ts";
import { Lock, LockHeld } from "./lock.ts";
import { planText, currentShell, type Step } from "./plan.ts";
import { planCheck, planExport, type ExportPlanContext } from "./plan_export.ts";
import { findFreePort, listeningPids, portAnswers } from "./port.ts";
import { reportJSON, reportText, type RunResult } from "./report.ts";
import { runSteps, stopChildren, type StepRun } from "./run.ts";
import { UsageError } from "./options.ts";
import { findTool, missingToolMessage } from "./tools.ts";

// The runners of `uxmodel export` and `uxmodel check`. Each has its own result file, and neither
// touches last-run.json or the views folder, which belong to `run`

/** The step's Playwright, or a message that says where it looked. */
function playwrightOf(root: string): { found: string } | { message: string } {
  const tool = findTool(root, "playwright");
  return "found" in tool
    ? { found: tool.found }
    : { message: missingToolMessage(root, "playwright", tool.looked) };
}

/** Runs `body` with Ctrl-C handled the way `run` handles it. */
async function withInterrupts<T>(body: (interrupted: () => boolean) => Promise<T>): Promise<T> {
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
    return await body(() => interrupts > 0);
  } finally {
    process.off("SIGINT", onInterrupt);
  }
}

/** The result of a command that is not a full run: no views, and a result file of its own. */
function resultOf(
  env: CliEnv,
  name: string,
  argv: readonly string[],
  runs: StepRun[],
  extra: Pick<
    RunResult,
    "port" | "ms" | "exitCode" | "blocked" | "restored" | "changed" | "portLeft"
  >
): RunResult {
  let commit = "";
  try {
    commit = headCommit(env.root);
  } catch {
    // a check needs no repository
  }
  return {
    args: argv,
    commit,
    dirty     : false,
    ci        : Boolean(process.env.CI),
    update    : false,
    steps     : runs,
    views     : [],
    rewritten : [],
    logDir    : runDir(env.config),
    viewsOut  : "",
    viewsDir  : env.config.viewsDir,
    diffDirs  : [],
    resultFile: `${name}-run.json`,
    ...extra,
  };
}

/** Writes the terminal block and the command's own JSON. */
function report(env: CliEnv, name: string, result: RunResult): void {
  const shell = currentShell();
  console.log(reportText(result, shell));
  fs.writeFileSync(
    path.join(env.root, runDir(env.config), `${name}-run.json`),
    JSON.stringify(reportJSON(result, shell), null, 1) + "\n"
  );
}

/** Where a command's file is: the one named on the command line, or the config's. */
const fileOf = (env: CliEnv, named: string | null) =>
  named === null
    ? path.resolve(env.root, exportFileOf(env.config))
    : path.resolve(process.cwd(), named);

/** Runs `uxmodel export` for the app `env` names, and returns the exit code. */
export async function runExport(argv: readonly string[], env: CliEnv): Promise<number> {
  const { config, root } = env;
  let opts;
  try {
    opts = parseExportArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`uxmodel export: ${e.message}\n\n${exportUsage}`);
    return 2;
  }
  if (opts.help) {
    console.log(exportUsage);
    return 0;
  }
  const file = fileOf(env, opts.out);
  const planWith = (port: number, ownPort: boolean, playwright?: string): Step[] =>
    planExport({ config, root, file, port, ownPort, playwright });
  try {
    planWith(0, true);
  } catch (e) {
    if (!(e instanceof NoReader)) throw e;
    console.error(`uxmodel export: ${e.message}; add a reader to it`);
    return 3;
  }

  const tool = playwrightOf(root);
  if (opts.dryRun) {
    console.log(
      planText(
        planWith(
          opts.port ?? (await findFreePort()) ?? 0,
          true,
          "found" in tool ? tool.found : undefined
        ),
        currentShell()
      )
    );
    return 0;
  }
  if ("message" in tool) {
    console.error(`uxmodel: ${tool.message}`);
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
  try {
    return await withInterrupts(async (interrupted) => {
      const start = Date.now();
      const dirtyBefore = dirtyPaths(root);
      let blocked = await leftServer(env, lock);
      if (blocked) lock.restoreReplaced();
      let port: number | null = null;
      let ownPort = true;
      if (!blocked) {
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
      let runs: StepRun[] = [];
      let restored: string[] = [];
      let changed: string[] = [];
      if (!blocked) {
        try {
          runs = await runSteps(planWith(port ?? 0, ownPort, tool.found), {
            config,
            root,
            verbose: opts.verbose,
            update : false,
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
      const failed = runs.some((r) => r.status === "fail");
      const exitCode = interrupted() ? 130 : blocked ? 3 : failed ? 1 : 0;
      report(
        env,
        "export",
        resultOf(env, "export", argv, runs, {
          port,
          ms: Date.now() - start,
          exitCode,
          blocked,
          restored,
          changed,
          portLeft,
        })
      );
      if (exitCode === 0) say(`wrote ${file}`);
      return exitCode;
    });
  } finally {
    lock.release();
  }
}

/** The warning for an export older than the app's source, or null. */
export function staleExport(env: CliEnv, file: string): string | null {
  const { config, root } = env;
  const written = fs.statSync(file).mtimeMs;
  const source = newestSource({
    root,
    bundles   : [],
    sourceDirs: config.build.sourceDirs,
    skipDirs  : config.build.skipDirs,
    runDir    : runDir(config),
    port      : 0,
  });
  return source > written
    ? `${path.relative(process.cwd(), file) || file} is older than the app's source, so it may not describe the app; run uxmodel export`
    : null;
}

/** Runs `uxmodel check` for the app `env` names, and returns the exit code. */
export async function runCheck(argv: readonly string[], env: CliEnv): Promise<number> {
  const { config, root } = env;
  let opts;
  try {
    opts = parseCheckArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`uxmodel check: ${e.message}\n\n${checkUsage}`);
    return 2;
  }
  if (opts.help) {
    console.log(checkUsage);
    return 0;
  }
  const file = fileOf(env, opts.from);
  const tool = playwrightOf(root);
  const ctx = (playwright?: string): ExportPlanContext => ({ config, root, file, playwright });
  if (opts.dryRun) {
    console.log(planText(planCheck(ctx("found" in tool ? tool.found : undefined)), currentShell()));
    return 0;
  }
  // a file that cannot be used is the config's or the user's to fix, so it is not a failed test
  if (!fs.existsSync(file)) {
    console.error(`uxmodel check: there is no export at ${file}; run uxmodel export first`);
    return 3;
  }
  try {
    parseExport(fs.readFileSync(file, "utf8"), config.name);
  } catch (e) {
    if (!(e instanceof BadExport)) throw e;
    console.error(`uxmodel check: ${file}: ${e.message}`);
    return 3;
  }
  const stale = staleExport(env, file);
  if (stale) say(`warning: ${stale}`);

  if ("message" in tool) {
    console.error(`uxmodel: ${tool.message}`);
    return 3;
  }

  fs.mkdirSync(path.join(root, runDir(config)), { recursive: true });
  let lock: Lock;
  try {
    lock = Lock.acquire(path.join(root, runDir(config), "check-lock"), (msg) => say(msg));
  } catch (e) {
    if (!(e instanceof LockHeld)) throw e;
    console.error(`uxmodel: ${e.message}`);
    return 3;
  }
  try {
    return await withInterrupts(async (interrupted) => {
      const start = Date.now();
      const runs = await runSteps(planCheck(ctx(tool.found)), {
        config,
        root,
        verbose: opts.verbose,
        update : false,
        lock,
        interrupted,
        say,
      });
      const failed = runs.some((r) => r.status === "fail");
      const exitCode = interrupted() ? 130 : failed ? 1 : 0;
      report(
        env,
        "check",
        resultOf(env, "check", argv, runs, {
          port: null,
          ms  : Date.now() - start,
          exitCode,
          blocked : null,
          restored: [],
          changed : [],
          portLeft: null,
        })
      );
      return exitCode;
    });
  } finally {
    lock.release();
  }
}
