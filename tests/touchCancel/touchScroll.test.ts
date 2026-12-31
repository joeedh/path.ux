import { afterEach, beforeAll, describe, expect, test } from "vitest";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
  pushModalLight,
} from "../../scripts/path-controller/util/simple_events";
import { UIBase } from "../../scripts/core/ui_base";
import type { Button } from "../../scripts/widgets/ui_button";
import "../../scripts/pathux";
import { clearTimersAfterFile } from "../support/fileTimers";

// A handler set with letTouchScroll leaves a finger free to scroll, and a Button's touch release
// acts once, with the browser's click after it dropped

clearTimersAfterFile();

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
});

/** Dispatches a cancelable touch event of `type` on the window, and says whether it was prevented. */
function touch(type: string) {
  const e = new Event(type, { cancelable: true, bubbles: true });
  Object.assign(e, { touches: [] });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

describe("letTouchScroll", () => {
  test("without it, a modal takes every touch event", () => {
    pushModalLight({ on_pointerup() {} });
    expect([touch("touchstart"), touch("touchmove"), touch("touchend")]).toEqual([
      true,
      true,
      true,
    ]);
  });

  test("with it, the start and the moves are the browser's, and the end is still taken", () => {
    pushModalLight({ letTouchScroll: true, on_pointerup() {} });
    expect([touch("touchstart"), touch("touchmove"), touch("touchend")]).toEqual([
      false,
      false,
      true,
    ]);
  });
});

describe("a Button under a finger", () => {
  function makeButton() {
    const button = UIBase.createElement("button-x") as Button;
    document.body.appendChild(button);
    button.checkInit();
    const clicks: string[] = [];
    button.onclick = (e) => {
      clicks.push(e.type);
    };
    return { button, clicks };
  }

  function pointer(button: HTMLElement, type: string, pointerType: string) {
    button.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, pointerType, bubbles: true, composed: true })
    );
  }

  test("a touch release acts once, and the click after it is dropped", () => {
    const { button, clicks } = makeButton();
    pointer(button, "pointerdown", "touch");
    pointer(button, "pointerup", "touch");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toEqual(["pointerup"]);
  });

  test("a mouse clicks through the DOM, as before", () => {
    const { button, clicks } = makeButton();
    pointer(button, "pointerdown", "mouse");
    pointer(button, "pointerup", "mouse");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toEqual(["click"]);
  });

  test("a cancelled touch acts on nothing", () => {
    const { button, clicks } = makeButton();
    pointer(button, "pointerdown", "touch");
    // a scroll's pointercancel, after which the browser sends no pointerup
    window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, pointerType: "touch" }));
    expect(clicks).toEqual([]);
    expect(button._pressed).toBe(false);
    expect(modalstack).toHaveLength(0);
  });
});
