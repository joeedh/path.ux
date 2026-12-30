import { afterEach, describe, expect, test, vi } from "vitest";
import { leftRight } from "./support";
import { contextWrangler } from "../../scripts/screen/ScreenArea";
import { setKeyboardDom, startEvents, stopEvents } from "../../scripts/screen/FrameManager";
import { HotKey, KeyMap } from "../../scripts/path-controller/util/simple_events";
import type { UIBase } from "../../scripts/core/ui_base";

// Where the screen sends a key press, and what a popup listens for

const press = () => new KeyboardEvent("keydown", { key: "a" });

describe("a key press", () => {
  test("leaves no area on the context stack when a keymap throws", () => {
    const { screen, left } = leftRight();
    screen.sareas.active = left;
    left.area!.getKeyMaps = () => {
      throw new Error("no keymaps");
    };
    expect(() => screen.execKeyMap(press())).toThrow("no keymaps");
    expect(contextWrangler.stack).toEqual([]);
  });

  test("leaves no area on the context stack when the editor's handler throws", () => {
    const { left } = leftRight();
    const fail = () => {
      throw new Error("no handler");
    };
    Object.assign(left.area!, { on_keydown: fail, on_keyup: fail });
    expect(() => left.on_keydown(press())).toThrow("no handler");
    expect(() => left.on_keyup(press())).toThrow("no handler");
    expect(contextWrangler.stack).toEqual([]);
  });

  test("reaches the screen's keymap when the active tile has no editor", () => {
    const { screen, left } = leftRight();
    screen.sareas.active = left;
    left.area = undefined;
    const handle = vi.spyOn(screen.keymap, "handle").mockReturnValue(true);
    expect(screen.execKeyMap(press())).toBe(true);
    expect(handle).toHaveBeenCalledOnce();
  });
});

describe("getHotKey", () => {
  test("matches a whole tool path, with or without arguments", () => {
    const { screen } = leftRight();
    const all = new HotKey("A", [], "app.undo_all()");
    const undo = new HotKey("B", [], "app.undo(steps=1)");
    const bare = new HotKey("C", [], "app.redo");
    screen.keymap = new KeyMap([all, undo, bare]);
    expect(screen.getHotKey("app.undo")).toBe(undo);
    expect(screen.getHotKey("app.undo_all")).toBe(all);
    expect(screen.getHotKey("app.redo")).toBe(bare);
    expect(screen.getHotKey("app")).toBeUndefined();
  });

  test("asks the active editor before the others", () => {
    const { screen, left, right } = leftRight();
    screen.keymap = new KeyMap([]);
    const first = new HotKey("A", [], "app.go()");
    const second = new HotKey("B", [], "app.go()");
    left.area!.getKeyMaps = () => [new KeyMap([first])];
    right.area!.getKeyMaps = () => [new KeyMap([second])];
    screen.sareas.active = right;
    expect(screen.getHotKey("app.go")).toBe(second);
  });
});

describe("setKeyboardDom", () => {
  afterEach(() => {
    stopEvents();
    setKeyboardDom(window);
  });

  test("moves the key listeners to the window it is given", () => {
    const { screen } = leftRight();
    const keydown = vi.spyOn(screen, "on_keydown").mockImplementation(() => {});
    stopEvents();
    startEvents(() => screen);
    const other = new EventTarget() as unknown as Window;
    setKeyboardDom(other);
    window.dispatchEvent(press());
    expect(keydown).not.toHaveBeenCalled();
    other.dispatchEvent(press());
    expect(keydown).toHaveBeenCalledOnce();
    stopEvents();
    other.dispatchEvent(press());
    expect(keydown).toHaveBeenCalledOnce();
  });
});

test("a closed popup leaves no listener on the screen", () => {
  const { screen, left } = leftRight();
  screen._popup_safe = 0;
  const added = vi.spyOn(screen, "addEventListener");
  const removed = vi.spyOn(screen, "removeEventListener");
  screen._popup(left as unknown as UIBase, 5, 5).end();
  const heard = (calls: unknown[][]) => calls.map(([type, cb]) => [type, cb]);
  expect(added.mock.calls.length).toBe(3);
  expect(heard(removed.mock.calls)).toEqual(expect.arrayContaining(heard(added.mock.calls)));
});
