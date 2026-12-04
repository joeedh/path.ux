import { afterEach, describe, expect, test } from "vitest";

import { Screen, startEvents, stopEvents } from "../scripts/screen/FrameManager";
import { ScreenArea } from "../scripts/screen/ScreenArea";

// A key release reaches the editor of the active area, as a key press does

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
    const fakeScreen = { sareas: { active: { on_keyup: (e: KeyboardEvent) => seen.push(e.key) } } };

    Screen.prototype.on_keyup.call(
      fakeScreen as unknown as Screen,
      new KeyboardEvent("keyup", { key: "a" })
    );

    expect(seen).toEqual(["a"]);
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
