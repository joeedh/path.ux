import { describe, expect, test, vi } from "vitest";
import { leftRight, settle } from "./support";
import type { AreaAny } from "../../scripts/screen/ScreenArea";
import { purgeUpdateStack } from "../../scripts/screen/FrameManager";
import { DataPathError } from "../../scripts/path-controller/controller/controller";

// A widget whose update throws does not stop the updates of the others

/** Counts `area`'s updates, and throws from each one if `error` is given. */
function counted(area: AreaAny, error?: Error) {
  const update = area.update;
  const count = { updates: 0 };
  area.update = function () {
    count.updates++;
    if (error) {
      throw error;
    }
    update.call(this);
  };
  return count;
}

describe("a widget that throws from update()", () => {
  test.each(["left", "right"] as const)(
    "in the %s tile leaves the other tile updating",
    (which) => {
      const tiles = leftRight();
      const { screen } = tiles;
      const other = which === "left" ? tiles.right : tiles.left;
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      counted(tiles[which].area!, new Error("boom"));
      const good = counted(other.area!);
      // the tile updates its editor and the pass visits it again, so it is two a pass
      for (let pass = 1; pass <= 3; pass++) {
        do {
          screen.update();
        } while (screen._update_gen);
        expect(good.updates).toBe(pass * 2);
      }
      expect(log.mock.calls.filter(([m]) => String(m).includes("boom")).length).toBeGreaterThan(0);
      log.mockRestore();
    }
  );

  test("makes completeUpdate throw once every widget has been updated", () => {
    const { screen, left, right } = leftRight();
    counted(right.area!, new Error("boom"));
    const good = counted(left.area!);
    expect(() => screen.completeUpdate()).toThrow("boom");
    expect(good.updates).toBeGreaterThan(0);
  });

  test("is reported once in a pass, and a data path error not at all", () => {
    const { screen, left, right } = leftRight();
    counted(left.area!, new Error("boom"));
    counted(right.area!, new DataPathError("no such path"));
    const heard: unknown[] = [];
    vi.spyOn(console, "log").mockImplementation((m) => heard.push(m));
    screen._update_gen = undefined;
    screen.update();
    while (screen._update_gen) {
      screen.update();
    }
    vi.restoreAllMocks();
    expect(heard.filter((m) => String(m).includes("boom"))).toHaveLength(1);
    expect(heard.filter((m) => String(m).includes("no such path"))).toHaveLength(0);
    delete (left.area as Partial<AreaAny>).update;
    delete (right.area as Partial<AreaAny>).update;
    settle(screen);
  });
});

describe("two screens", () => {
  /** Begins a pass on `screen` and steps it until it pauses in the first tile it reaches. */
  function pauseFirst(tiles: ReturnType<typeof leftRight>) {
    const { screen, left, right } = tiles;
    // the pass visits the last tile first
    const update = right.area!.update;
    right.area!.update = function () {
      const until = performance.now() + 25;
      while (performance.now() < until) {
        // wait
      }
      update.call(this);
    };
    const rest = counted(left.area!);
    screen._update_gen = undefined;
    while (!screen._update_gen) {
      screen.update();
    }
    screen.update();
    expect(screen._update_gen).toBeDefined();
    expect(rest.updates).toBe(0);
    return { screen, rest };
  }

  /** Runs the paused pass to its end. */
  function resume(screen: ReturnType<typeof leftRight>["screen"]) {
    while (screen._update_gen) {
      screen.update();
    }
  }

  test("do not end each other's passes", () => {
    const { screen, rest } = pauseFirst(leftRight());
    leftRight().screen.completeUpdate();
    resume(screen);
    expect(rest.updates).toBe(2);
  });

  test("both have their pass ended by purgeUpdateStack, and begin another after it", () => {
    const a = pauseFirst(leftRight());
    const b = pauseFirst(leftRight());
    purgeUpdateStack();
    for (const { screen, rest } of [a, b]) {
      resume(screen);
      expect(rest.updates).toBe(0);
      settle(screen);
      expect(rest.updates).toBeGreaterThan(0);
    }
  });

  test("have only their own pass ended by the method of that name", () => {
    const a = pauseFirst(leftRight());
    const b = pauseFirst(leftRight());
    a.screen.purgeUpdateStack();
    expect(a.screen._update_gen).toBeUndefined();
    resume(b.screen);
    expect(b.rest.updates).toBe(2);
  });
});
