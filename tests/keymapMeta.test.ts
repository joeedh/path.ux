import { describe, expect, test } from "vitest";
import {
  HotKey,
  KeyMap,
  keymap,
  type KeyModifiers,
} from "../scripts/path-controller/util/simple_events";

interface Held {
  shift?: boolean;
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
}

/** Whether a binding with these modifiers runs when the key arrives with `held`. */
function fires(mods: KeyModifiers[], held: Held): boolean {
  let ran = false;
  const map = new KeyMap([new HotKey("S", mods, () => (ran = true))]);
  const event = {
    keyCode : keymap["S"],
    shiftKey: held.shift === true,
    altKey  : held.alt === true,
    ctrlKey : held.ctrl === true,
    metaKey : held.meta === true,
  } as KeyboardEvent;

  const handled = map.handle({} as never, event);
  expect(handled).toBe(ran);
  return ran;
}

describe("KeyMap.handle and the Meta key", () => {
  test("a binding whose only modifier is Meta runs", () => {
    expect(fires(["meta"], { meta: true })).toBe(true);
    expect(fires(["META"], { meta: true })).toBe(true);
  });

  test("Meta beside another modifier runs", () => {
    expect(fires(["meta", "shift"], { meta: true, shift: true })).toBe(true);
  });

  test("the older name `command` still means Meta", () => {
    const command = "command" as KeyModifiers;
    expect(fires([command], { meta: true })).toBe(true);
    expect(fires(["meta", command], { meta: true })).toBe(true);
  });

  test("a binding runs only on exactly its modifiers", () => {
    expect(fires(["meta"], {})).toBe(false);
    expect(fires(["meta"], { meta: true, shift: true })).toBe(false);
    expect(fires(["ctrl"], { meta: true })).toBe(false);
    expect(fires([], { meta: true })).toBe(false);
    expect(fires(["ctrl"], { ctrl: true })).toBe(true);
    expect(fires([], {})).toBe(true);
  });
});
