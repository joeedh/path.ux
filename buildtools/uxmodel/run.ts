import fs from "node:fs";
import path from "node:path";

import type { Lock } from "./lock.ts";
import { viewsOut, type UxModelConfig } from "./config.ts";
import type { Step } from "./plan.ts";
import { duration } from "./report.ts";
import { readPlaywright, readVitest, type PlaywrightResult, type VitestResult } from "./results.ts";
import { killTree, liveChildren, logTail, runChild } from "./spawn.ts";

// Running a plan's steps: each starts once the steps it waits for are done, so the specs and the
// unit tests run side by side, and a step that cannot run is skipped with the reason

/** How one step ended. */
export interface StepRun {
  readonly step: Step;
  readonly status: "pass" | "fail" | "skipped";
  readonly ms: number;
  /** Why it was skipped, or why it failed when no report says. */
  readonly reason: string;
  readonly playwright?: PlaywrightResult;
  readonly vitest?: VitestResult;
  /** The log's last lines, for a step that failed without writing its JSON. */
  readonly tail?: readonly string[];
}

/** What the runner needs from main. */
export interface RunContext {
  readonly config: UxModelConfig;
  readonly root: string;
  readonly verbose: boolean;
  readonly update: boolean;
  readonly lock: Lock;
  /** Whether Ctrl-C was pressed; no step starts after it. */
  readonly interrupted: () => boolean;
  readonly say: (line: string) => void;
}

const unCR = (text: string) => text.replace(/\r\n/g, "\n");

/** Why a step that waits on a view should not run, or null to run it. */
function staleReason(step: Step, ctx: RunContext): string | null {
  if (!step.skipWhenStale || ctx.update) return null;
  const fresh = path.join(ctx.root, viewsOut(ctx.config), path.basename(step.skipWhenStale));
  const file = path.join(ctx.root, step.skipWhenStale);
  if (!fs.existsSync(fresh)) return null;
  const committed = fs.existsSync(file) ? unCR(fs.readFileSync(file, "utf8")) : null;
  return committed === unCR(fs.readFileSync(fresh, "utf8"))
    ? null
    : `${path.basename(step.skipWhenStale)} is stale`;
}

/** Runs one step's child and reads its report. */
async function runStep(step: Step, ctx: RunContext): Promise<StepRun> {
  const start = Date.now();
  if (step.json) fs.rmSync(path.join(ctx.root, step.json), { force: true });
  if (step.emptyFirst) {
    fs.rmSync(path.join(ctx.root, step.emptyFirst), { recursive: true, force: true });
  }
  const child = await runChild(step, ctx.root, {
    verbose: ctx.verbose,
    onStart: (pid) => ctx.lock.addChild(pid),
  });
  const ms = child.ms;
  const failed = (reason: string): StepRun => ({
    step,
    status: "fail",
    ms,
    reason,
    tail: logTail(ctx.root, step.log),
  });

  if (step.kind === "build") {
    if (child.code !== 0) return failed(`the build exited with ${child.code}`);
    const stale = ctx.config.build.bundles.filter((f) => {
      const file = path.join(ctx.root, f);
      return !fs.existsSync(file) || fs.statSync(file).mtimeMs < start - 1000;
    });
    if (stale.length) return failed(`the build did not write ${stale.join(", ")}`);
    return { step, status: "pass", ms, reason: "" };
  }

  const jsonFile = step.json ? path.join(ctx.root, step.json) : "";
  if (!jsonFile || !fs.existsSync(jsonFile)) {
    return failed(`exited with ${child.code ?? "a signal"} and wrote no report`);
  }
  const text = fs.readFileSync(jsonFile, "utf8");
  try {
    if (step.kind === "playwright") {
      const playwright = readPlaywright(text, ctx.config.specs.testDir);
      const bad = playwright.failures.length > 0 || playwright.errors.length > 0;
      const status = bad || child.code !== 0 ? "fail" : "pass";
      const reason =
        playwright.errors[0] ?? (status === "fail" && !bad ? `exited with ${child.code}` : "");
      return {
        step,
        status,
        ms,
        reason,
        playwright,
        ...(reason && !bad ? { tail: logTail(ctx.root, step.log) } : {}),
      };
    }
    const vitest = readVitest(text, ctx.root);
    const bad = vitest.failures.length > 0;
    const status = bad || child.code !== 0 ? "fail" : "pass";
    const reason = status === "fail" && !bad ? `exited with ${child.code}` : "";
    return {
      step,
      status,
      ms,
      reason,
      vitest,
      ...(reason ? { tail: logTail(ctx.root, step.log) } : {}),
    };
  } catch (e) {
    return failed(`its report could not be read: ${(e as Error).message}`);
  }
}

/** Runs the steps, each once those it waits for are done, and returns how each ended. */
export async function runSteps(steps: readonly Step[], ctx: RunContext): Promise<StepRun[]> {
  const done = new Map<string, StepRun>();
  const running = new Map<string, Promise<void>>();
  const queue = [...steps];
  let buildFailed = false;

  while (queue.length > 0 || running.size > 0) {
    for (const step of [...queue]) {
      if (!step.after.every((name) => done.has(name))) continue;
      queue.splice(queue.indexOf(step), 1);
      const skip = ctx.interrupted()
        ? "interrupted"
        : buildFailed
          ? "the build failed"
          : staleReason(step, ctx);
      if (skip) {
        done.set(step.name, { step, status: "skipped", ms: 0, reason: skip });
        ctx.say(`${step.name} skipped: ${skip}`);
        continue;
      }
      ctx.say(`${step.name} started`);
      // a schema spec that failed before writing its view leaves its staleness unknown
      const unchecked =
        step.skipWhenStale &&
        !ctx.update &&
        steps.some((s) => s.args.includes(ctx.config.specs.schema))
          ? !fs.existsSync(
              path.join(ctx.root, viewsOut(ctx.config), path.basename(step.skipWhenStale))
            )
          : false;
      running.set(
        step.name,
        runStep(step, ctx).then((ran) => {
          const run = unchecked
            ? { ...ran, reason: `${path.basename(step.skipWhenStale ?? "")} was not checked` }
            : ran;
          done.set(step.name, run);
          running.delete(step.name);
          if (step.kind === "build" && run.status === "fail") buildFailed = true;
          const status = ctx.interrupted() && run.status === "fail" ? "stopped" : run.status;
          ctx.say(`${step.name} ${status === "pass" ? "ok" : status} (${duration(run.ms)})`);
        })
      );
    }
    if (running.size > 0) await Promise.race(running.values());
  }
  return steps.map((s) => done.get(s.name) as StepRun);
}

/** Waits up to `ms` for the children to exit on their own, then stops any still running. */
export async function stopChildren(ms: number, skipWait: () => boolean) {
  if (process.platform !== "win32") {
    for (const child of liveChildren) {
      if (child.pid !== undefined) process.kill(-child.pid, "SIGINT");
    }
  }
  const until = Date.now() + ms;
  while (liveChildren.size > 0 && Date.now() < until && !skipWait()) {
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const child of liveChildren) killTree(child);
}
