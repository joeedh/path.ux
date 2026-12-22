import fs from "node:fs";

// The per-checkout lock: one pnpm run uxmodel at a time. It records the command's pid and each
// child's, so a run after a hard kill can name the processes the killed run left behind

/** What the lock file holds. */
export interface LockRecord {
  readonly pid: number;
  /** When the run started, in ms since the epoch. */
  readonly started: number;
  readonly children: readonly number[];
  /** The port the run serves on, once chosen. */
  readonly port?: number;
}

/** A lock older than this is stale whatever its pids say, since Windows reuses pids. */
export const MAX_LOCK_AGE = 60 * 60 * 1000;

/** Why the lock could not be taken, with what to print. */
export class LockHeld extends Error {}

/** Whether a pid names a live process. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM means the process exists but belongs to someone else
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The command that stops a process and its children. */
export function killCommand(pid: number): string {
  return process.platform === "win32" ? `taskkill /pid ${pid} /T /F` : `kill -- -${pid}`;
}

function readLock(file: string): LockRecord | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    const rec = parsed as Partial<LockRecord>;
    if (typeof rec.pid !== "number" || typeof rec.started !== "number") return null;
    return {
      pid     : rec.pid,
      started : rec.started,
      children: Array.isArray(rec.children)
        ? rec.children.filter((c) => typeof c === "number")
        : [],
      ...(typeof rec.port === "number" ? { port: rec.port } : {}),
    };
  } catch {
    return null;
  }
}

/** The lock of a running command, written with `wx` and released by `release`. */
export class Lock {
  readonly file: string;
  /** The stale lock this one replaced, whose server may still be running. */
  readonly replaced: LockRecord | null;
  private rec: LockRecord;

  private constructor(file: string, rec: LockRecord, replaced: LockRecord | null) {
    this.file = file;
    this.rec = rec;
    this.replaced = replaced;
  }

  /**
   * Takes the lock, or throws LockHeld naming the run that holds it. A stale lock is removed, and
   * the warning about it is passed to `warn`.
   */
  static acquire(
    file: string,
    warn: (msg: string) => void,
    now = Date.now(),
    alive: (pid: number) => boolean = pidAlive
  ): Lock {
    const rec: LockRecord = { pid: process.pid, started: now, children: [] };
    let replaced: LockRecord | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.writeFileSync(file, JSON.stringify(rec), { flag: "wx" });
        return new Lock(file, rec, replaced);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      const held = readLock(file);
      const since = held ? new Date(held.started).toISOString() : "an unknown time";
      if (held && now - held.started > MAX_LOCK_AGE) {
        warn(`removing a lock older than 60 minutes (pid ${held.pid}, started ${since})`);
      } else if (held && alive(held.pid)) {
        throw new LockHeld(
          `another pnpm run uxmodel is running in this checkout (pid ${held.pid}, started ${since})`
        );
      } else if (held?.children.some(alive)) {
        const pids = held.children.filter(alive);
        throw new LockHeld(
          [
            `an earlier pnpm run uxmodel (pid ${held.pid}) was killed and left these running: ${pids.join(", ")}`,
            `stop them with ${pids.map(killCommand).join("; ")}, then run again`,
          ].join("\n")
        );
      } else {
        warn(`removing a stale lock (pid ${held?.pid ?? "unknown"}, started ${since})`);
      }
      replaced = held;
      fs.rmSync(file, { force: true });
    }
    throw new LockHeld(`could not take the lock ${file}`);
  }

  /** Records a child's pid, so a later run can name it after a hard kill. */
  addChild(pid: number) {
    this.rec = { ...this.rec, children: [...this.rec.children, pid] };
    fs.writeFileSync(this.file, JSON.stringify(this.rec));
  }

  /** Records the port, so a later run can find a server a hard kill left behind. */
  setPort(port: number) {
    this.rec = { ...this.rec, port };
    fs.writeFileSync(this.file, JSON.stringify(this.rec));
  }

  /** Puts back the stale lock this one replaced, so later runs keep refusing as this one did. */
  restoreReplaced() {
    if (this.replaced) fs.writeFileSync(this.file, JSON.stringify(this.replaced));
    else this.release();
  }

  release() {
    const held = readLock(this.file);
    if (held?.pid === this.rec.pid) fs.rmSync(this.file, { force: true });
  }
}
