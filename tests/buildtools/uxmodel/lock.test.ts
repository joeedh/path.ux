// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { Lock, LockHeld, MAX_LOCK_AGE } from "../../../buildtools/uxmodel/lock.ts";

describe("Lock", () => {
  let dir = "";
  let file = "";
  const warnings: string[] = [];
  const warn = (msg: string) => warnings.push(msg);
  const now = 1_000_000_000_000;
  const write = (rec: object) => fs.writeFileSync(file, JSON.stringify(rec));

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-lock-"));
    file = path.join(dir, "lock");
    warnings.length = 0;
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("a free lock is taken, records children, and is released", () => {
    const lock = Lock.acquire(file, warn, now, () => false);
    lock.addChild(4242);
    const held = JSON.parse(fs.readFileSync(file, "utf8")) as { pid: number; children: number[] };
    expect(held.pid).toBe(process.pid);
    expect(held.children).toEqual([4242]);
    lock.release();
    expect(fs.existsSync(file)).toBe(false);
    expect(warnings).toEqual([]);
  });

  test("a live holder refuses the run", () => {
    write({ pid: 77, started: now - 1000, children: [] });
    expect(() => Lock.acquire(file, warn, now, (pid) => pid === 77)).toThrow(LockHeld);
    expect(() => Lock.acquire(file, warn, now, (pid) => pid === 77)).toThrow(
      /another pnpm run uxmodel is running in this checkout \(pid 77/
    );
  });

  test("a dead holder's lock is stale, and is taken over with a warning", () => {
    write({ pid: 77, started: now - 1000, children: [78], port: 5070 });
    const lock = Lock.acquire(file, warn, now, () => false);
    expect(warnings[0]).toMatch(/removing a stale lock \(pid 77/);
    expect(lock.replaced).toEqual({ pid: 77, started: now - 1000, children: [78], port: 5070 });
    lock.restoreReplaced();
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ pid: 77, port: 5070 });
  });

  test("the port is recorded, and a fresh lock replaced nothing", () => {
    const lock = Lock.acquire(file, warn, now, () => false);
    expect(lock.replaced).toBe(null);
    lock.setPort(5071);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ port: 5071 });
    lock.release();
  });

  test("a dead holder with a live child names the child and how to stop it", () => {
    write({ pid: 77, started: now - 1000, children: [78, 79] });
    expect(() => Lock.acquire(file, warn, now, (pid) => pid === 79)).toThrow(
      /was killed and left these running: 79\n.*79/
    );
  });

  test("a lock older than an hour is stale whatever its pids say", () => {
    write({ pid: 77, started: now - MAX_LOCK_AGE - 1, children: [] });
    const lock = Lock.acquire(file, warn, now, () => true);
    expect(warnings[0]).toMatch(/older than 60 minutes/);
    lock.release();
  });

  test("an unreadable lock is stale", () => {
    fs.writeFileSync(file, "not json");
    Lock.acquire(file, warn, now, () => true).release();
    expect(warnings[0]).toMatch(/stale lock/);
  });
});
