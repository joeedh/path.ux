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

  test("the screen hands it to the active area", () => {
    const seen: string[] = [];
    const fakeScreen = {
      mpos  : [0, 0],
      sareas: { active: { on_keyup: (e: KeyboardEvent) => seen.push(e.key) } },
    };

    Screen.prototype.on_keyup.call(
      fakeScreen as unknown as Screen,
      new KeyboardEvent("keyup", { key: "a" })
    );

    expect(seen).toEqual(["a"]);
  });

  test("a key-up over a text box does not reach the area, as its key-down did not", () => {
    const seen: string[] = [];
    const fakeScreen = {
      mpos  : [0, 0],
      sareas: { active: { on_keyup: (e: KeyboardEvent) => seen.push(e.key) } },
    };

    textbox.over = true;
    try {
      Screen.prototype.on_keyup.call(
        fakeScreen as unknown as Screen,
        new KeyboardEvent("keyup", { key: "a" })
      );
    } finally {
      textbox.over = false;
    }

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
