import { describe, expect, test, vi } from "vitest";
import { UIBase } from "../../scripts/core/ui_base";
import type { PopupContainer } from "../../scripts/screen/FrameManager_popup";
import { env, pointer, setupSliderTests } from "./harness";

// The library hooks the slider panel needs: history listeners on the tool stack, and a popup
// whose outside press goes no further

setupSliderTests();

function popup() {
  const p = UIBase.createElement("screen-popup-x") as unknown as PopupContainer;
  p.ctx = { screen: { _popup_safe: false, _popups: [] } } as never;
  document.body.appendChild(p);
  p.checkInit();
  return p;
}

function key(name: string, keyCode: number) {
  const e = new KeyboardEvent("keydown", { key: name });
  Object.defineProperty(e, "keyCode", { value: keyCode });
  window.dispatchEvent(e);
}

describe("tool stack history listeners", () => {
  test("a listener hears an undo and a redo before either runs", async () => {
    const stack = env.model.toolstack;
    const heard: string[] = [];
    const remove = stack.addHistoryListener((action) => heard.push(action));
    const undo = stack.undo();
    expect(heard).toEqual(["undo"]);
    await undo;
    await stack.redo();
    expect(heard).toEqual(["undo", "redo"]);
    remove();
    await stack.undo();
    expect(heard).toEqual(["undo", "redo"]);
  });

  test("a listener that throws does not stop the undo", async () => {
    const stack = env.model.toolstack;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    stack.addHistoryListener(() => {
      throw new Error("boom");
    });
    await expect(stack.undo()).resolves.toBeUndefined();
    error.mockRestore();
  });
});

describe("a popup that swallows an outside press", () => {
  test("the press closes it and reaches nothing below, nor does its release or click", () => {
    const p = popup();
    p.swallowOutsidePress();
    const below = document.createElement("div");
    document.body.appendChild(below);
    const heard: string[] = [];
    for (const type of ["pointerdown", "pointerup", "click"]) {
      below.addEventListener(type, () => heard.push(type));
    }
    below.dispatchEvent(pointer("pointerdown", 5, 5, 7));
    expect(p.done).toBe(true);
    below.dispatchEvent(pointer("pointerup", 5, 5, 7));
    below.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(heard).toEqual([]);
  });

  test("a press inside is left alone", () => {
    const p = popup();
    p.swallowOutsidePress();
    const inside = document.createElement("div");
    p.appendChild(inside);
    let heard = false;
    inside.addEventListener("pointerdown", () => (heard = true));
    inside.dispatchEvent(pointer("pointerdown"));
    expect(heard).toBe(true);
    expect(p.done).toBe(false);
  });

  test("a pass-through press closes it and reaches its target", () => {
    const p = popup();
    const other = document.createElement("div");
    document.body.appendChild(other);
    p.swallowOutsidePress((path) => path.includes(other));
    let heard = false;
    other.addEventListener("pointerdown", () => (heard = true));
    other.dispatchEvent(pointer("pointerdown"));
    expect(p.done).toBe(true);
    expect(heard).toBe(true);
  });

  test("ignoreOutsidePress keeps it open, as during a drag", () => {
    const p = popup();
    p.swallowOutsidePress();
    p.ignoreOutsidePress = () => true;
    const below = document.createElement("div");
    document.body.appendChild(below);
    let heard = false;
    below.addEventListener("pointerdown", () => (heard = true));
    below.dispatchEvent(pointer("pointerdown"));
    expect(p.done).toBe(false);
    expect(heard).toBe(true);
  });

  test("escapeCloses false leaves Escape to what runs inside", () => {
    const p = popup();
    p.closeEventSource = document.body;
    p.closeGestures = { click: false, move: false };
    p.startEvents();
    p.escapeCloses = () => false;
    key("Escape", 27);
    expect(p.done).toBe(false);
    p.escapeCloses = () => true;
    key("Escape", 27);
    expect(p.done).toBe(true);
  });
});
