// Probe for question 15: a binding the model would count as live that KeyMap.handle never takes
import { test, expect } from "vitest";
import { HotKey, KeyMap } from "../../../../scripts/path-controller/util/simple_events";

const press = (mods: { meta?: boolean; ctrl?: boolean }) =>
  ({
    keyCode : 65,
    shiftKey: false,
    altKey  : false,
    ctrlKey : !!mods.ctrl,
    metaKey : !!mods.meta,
  }) as unknown as KeyboardEvent;

test("a meta-only binding never fires, because metaKey adds both meta and command", () => {
  let ran = 0;
  const km = new KeyMap([new HotKey("A", ["META"], () => void ran++)]);
  expect(km.handle({} as never, press({ meta: true }))).toBe(false);
  expect(ran).toBe(0);

  const ctrl = new KeyMap([new HotKey("A", ["CTRL"], () => void ran++)]);
  expect(ctrl.handle({} as never, press({ ctrl: true }))).toBe(true);
  expect(ran).toBe(1);
});
