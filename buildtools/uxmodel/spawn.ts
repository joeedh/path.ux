import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import type { Step } from "./plan.ts";

// Starting a step's child as node plus the tool's entry file, never through a shell, so its pid
// is the real process and "Mobile Chrome" needs no quoting

/** How a child ended. */
export interface ChildResult {
  /** The exit code, or null when a signal ended it. */
  readonly code: number | null;
  readonly ms: number;
}

/** The children still running, so an interrupt can stop them. */
export const liveChildren = new Set<ChildProcess>();

/** Runs a step's child with its output in the step's log, and also on the terminal when verbose. */
export function runChild(
  step: Step,
  root: string,
  opts: { verbose: boolean; onStart?: (pid: number) => void }
): Promise<ChildResult> {
  const start = Date.now();
  const logFile = path.join(root, step.log);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  // without --verbose the child writes to the log itself, so a hard kill of the command leaves
  // it running to the end, where the next run's lock finds it, rather than dying on a broken pipe
  const fd = fs.openSync(logFile, "w");
  return new Promise((resolve) => {
    // detached children get their own process group to kill; on Windows a detached child would
    // open a console window, and Ctrl-C reaches every process on the console anyway
    const child = spawn(process.execPath, step.args, {
      cwd        : root,
      env        : { ...process.env, ...step.env },
      stdio      : opts.verbose ? ["ignore", "pipe", "pipe"] : ["ignore", fd, fd],
      detached   : process.platform !== "win32",
      windowsHide: true,
    });
    liveChildren.add(child);
    if (child.pid !== undefined) opts.onStart?.(child.pid);
    const write = (chunk: Buffer) => {
      fs.writeSync(fd, chunk);
      process.stdout.write(chunk);
    };
    child.stdout?.on("data", write);
    child.stderr?.on("data", write);
    let finished = false;
    const finish = (code: number | null) => {
      if (finished) return;
      finished = true;
      liveChildren.delete(child);
      fs.closeSync(fd);
      resolve({ code, ms: Date.now() - start });
    };
    child.once("error", (e) => {
      fs.writeSync(fd, `could not start: ${e.message}\n`);
      finish(127);
    });
    child.once("close", (code) => finish(code));
  });
}

/** Stops a child and everything it started. */
export function killTree(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    // already gone
  }
}

/** The last lines of a log, for a step that failed without writing its JSON. */
export function logTail(root: string, log: string, lines = 20): string[] {
  try {
    const text = fs.readFileSync(path.join(root, log), "utf8");
    // eslint-disable-next-line no-control-regex
    const plain = text.replace(/\x1b\[[0-9;]*m/g, "");
    return plain
      .split(/\r?\n/)
      .filter((l) => l.trim() !== "")
      .slice(-lines);
  } catch {
    return [];
  }
}
