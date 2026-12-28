import { beforeEach, describe, expect, test } from "vitest";
import { FirstEditor, SecondEditor, startApp } from "./fixedLayout/app";
import { contextWrangler } from "../scripts/screen/ScreenArea";
import type { Screen } from "../scripts/screen/FrameManager";

// The screen's update pass makes each area active while it updates it, and pauses when it has run
// for 20 ms. No area is left active during the pause, or after a pass that did not reach its end

/** Takes longer than the time a pass may run before it pauses. */
function spin() {
  const until = performance.now() + 25;
  while (performance.now() < until) {
    // wait
  }
}

function twoAreas(): { screen: Screen; first: FirstEditor; second: SecondEditor } {
  const screen = startApp(false).screen!;
  const right = screen.splitArea(screen.sareas[0], 0.5, false);
  right.switchEditor(SecondEditor, { deleteExisting: true });
  screen.completeUpdate();
  while (screen._update_gen) {
    screen.update();
  }
  return {
    screen,
    first : screen.sareas[0].area as unknown as FirstEditor,
    second: right.area as unknown as SecondEditor,
  };
}

/** Runs `act` in `area`'s `call`-th update: a pass updates it from its screen area, then itself. */
function inUpdate(area: SecondEditor, call: number, act: () => void) {
  const update = area.update;
  let calls = 0;
  area.update = function () {
    update.call(this);
    if (++calls === call) {
      act();
    }
  };
  return () => calls >= call;
}

/** Steps the screen until a pass has paused after making `area` active. */
function pauseIn(screen: Screen, area: SecondEditor) {
  const reached = inUpdate(area, 2, spin);
  for (let i = 0; i < 100 && !reached(); i++) {
    screen.update();
  }
  expect(reached()).toBe(true);
  expect(screen._update_gen).toBeDefined();
}

/** Ends the pass in progress and runs one whole pass after it. */
function finishPasses(screen: Screen) {
  for (let ended = 0, i = 0; ended < 2 && i < 100; i++) {
    const before = screen._update_gen;
    screen.update();
    if (before !== undefined && screen._update_gen === undefined) {
      ended++;
    }
  }
}

beforeEach(() => {
  document.body.innerHTML = "";
  contextWrangler.reset();
});

describe("the areas an update pass makes active", () => {
  test("are not active while the pass is paused", () => {
    const { screen, second } = twoAreas();
    pauseIn(screen, second);
    expect(contextWrangler.stack).toEqual([]);
    finishPasses(screen);
    expect(contextWrangler.stack).toEqual([]);
  });

  test("are not left active when a complete update replaces the paused pass", () => {
    const { screen, second } = twoAreas();
    pauseIn(screen, second);
    screen.completeUpdate();
    finishPasses(screen);
    expect(contextWrangler.stack).toEqual([]);
  });

  test("do not include an area closed during the pause", () => {
    const { screen, first, second } = twoAreas();
    pauseIn(screen, second);
    screen.collapseArea(screen.sareas.find((s) => (s.area as unknown) === second)!);
    finishPasses(screen);
    expect(contextWrangler.stack).toEqual([]);
    expect(contextWrangler.getLastArea()).toBe(first);
  });

  test("are not left active when a widget's update starts a complete update", () => {
    const { screen, second } = twoAreas();
    const nested = inUpdate(second, 2, () => screen.completeUpdate());
    finishPasses(screen);
    expect(nested()).toBe(true);
    expect(contextWrangler.stack).toEqual([]);
  });

  for (const call of [1, 2]) {
    test(`are not left active when update ${call} of an area throws`, () => {
      const { screen, second } = twoAreas();
      const thrown = inUpdate(second, call, () => {
        throw new Error("update failed");
      });
      finishPasses(screen);
      expect(thrown()).toBe(true);
      expect(contextWrangler.stack).toEqual([]);
    });
  }
});
