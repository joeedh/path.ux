import { afterEach, describe, expect, test, vi } from "vitest";

import { Screen, startEvents, stopEvents } from "../scripts/screen/FrameManager";
import { ScreenArea } from "../scripts/screen/ScreenArea";

// A key release reaches the editor of the active area, as a key press does

// whether the pointer is over a text box, as the screen's check reports it
const textbox = vi.hoisted(() => ({ over: false }));
vi.mock("../scripts/widgets/ui_textbox", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkForTextBox: () => textbox.over,
}));

type KeyUp = (e: KeyboardEvent) => void;

afterEach(() => {
  stopEvents();
});

describe("key-up", () => {
  test("the window's keyup reaches the screen", () => {
    const seen: string[] = [];
    const screen = { on_keyup: (e: KeyboardEvent) => seen.push(e.key), on_keydown() {} };

    startEvents(() => screen as unknown as Screen);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: " " }));

    expect(seen).toEqual([" "]);
  });

  /** A screen with two areas, either of which can be the active one, and no keymap of its own. */
  function fakeScreen() {
    const seen: string[] = [];
    const area = (name: string) => ({
      on_keydown: (e: KeyboardEvent) => seen.push(`${name} down ${e.key}`),
      on_keyup  : (e: KeyboardEvent) => seen.push(`${name} up ${e.key}`),
    });
    const canvas = area("canvas");
    const tabs = area("tabs");
    const screen = {
      mpos      : [0, 0],
      keysDown  : new Map(),
      sareas    : { active: canvas as unknown },
      execKeyMap: () => false,
    };
    const down = (key: string) =>
      Screen.prototype.on_keydown.call(
        screen as unknown as Screen,
        new KeyboardEvent("keydown", { key, code: key })
      );
    const up = (key: string) =>
      Screen.prototype.on_keyup.call(
        screen as unknown as Screen,
        new KeyboardEvent("keyup", { key, code: key })
      );
    return { seen, screen, canvas, tabs, down, up };
  }

  test("the screen hands a key-up to the area that had its key-down", () => {
    const { seen, down, up } = fakeScreen();

    down("a");
    up("a");

    expect(seen).toEqual(["canvas down a", "canvas up a"]);
  });

  test("a key-up goes to the area that had the key-down, wherever the pointer went", () => {
    const { seen, screen, tabs, down, up } = fakeScreen();

    down("Space");
    // the pointer moves onto another area, then over a text box
    screen.sareas.active = tabs;
    textbox.over = true;
    try {
      up("Space");
    } finally {
      textbox.over = false;
    }

    expect(seen).toEqual(["canvas down Space", "canvas up Space"]);
  });

  test("a key-up whose key-down went nowhere reaches no area", () => {
    const { seen, screen, down, up } = fakeScreen();

    // typed into a text box, then released after the pointer left it
    textbox.over = true;
    try {
      down("a");
    } finally {
      textbox.over = false;
    }
    up("a");

    // taken by the screen's keymap
    screen.execKeyMap = () => true;
    down("b");
    up("b");

    expect(seen).toEqual([]);
  });

  test("the area hands it to its editor inside the editor's context", () => {
    const seen: string[] = [];
    const editor = {
      active: false,
      push_ctx_active() {
        this.active = true;
      },
      pop_ctx_active() {
        this.active = false;
      },
      on_keyup(e: KeyboardEvent) {
        seen.push(`${e.key} ${this.active}`);
      },
    };

    const onKeyup = ScreenArea.prototype.on_keyup as unknown as KeyUp;
    onKeyup.call({ area: editor }, new KeyboardEvent("keyup", { key: "b" }));

    expect(seen).toEqual(["b true"]);
    expect(editor.active).toBe(false);
  });

  test("an area without an editor, or an editor without on_keyup, ignores it", () => {
    const onKeyup = ScreenArea.prototype.on_keyup as unknown as KeyUp;
    const e = new KeyboardEvent("keyup", { key: "c" });

    expect(() => onKeyup.call({ area: undefined }, e)).not.toThrow();
    expect(() =>
      onKeyup.call({ area: { push_ctx_active() {}, pop_ctx_active() {} } }, e)
    ).not.toThrow();
  });
});
