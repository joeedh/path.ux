// Probe for question 15: KeyMap.handle once never took a Meta binding the model counts as live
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

test("a meta-only binding fires, since the library fix of 2026-12-05", () => {
  let ran = 0;
  const km = new KeyMap([new HotKey("A", ["META"], () => void ran++)]);
  expect(km.handle({} as never, press({ meta: true }))).toBe(true);
  expect(ran).toBe(1);

  const ctrl = new KeyMap([new HotKey("A", ["CTRL"], () => void ran++)]);
  expect(ctrl.handle({} as never, press({ ctrl: true }))).toBe(true);
  expect(ran).toBe(2);
});
