import { afterEach, beforeAll, describe, expect, test } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_button";
import type { ButtonEventBase } from "../scripts/widgets/ui_button";
import { clearTimersAfterFile } from "./support/fileTimers";

// L7, a press arms and a release acts: a finger's press runs a button's `_onpress` at its
// release, and a cancelled press runs nothing; a mouse's press runs it at once

clearTimersAfterFile();

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

afterEach(() => {
  document.body.replaceChildren();
});

/** A button in a document whose `_onpress` counts its runs. */
function countingButton() {
  const button = UIBase.createElement("button-x") as ButtonEventBase;
  button.ctx = { screen: UIBase.createElement("container-x") } as unknown as UIBase["ctx"];
  document.body.appendChild(button);
  button.checkInit();
  const runs = { n: 0 };
  button._onpress = () => void runs.n++;
  return { button, runs };
}

function pointer(target: EventTarget, type: string, pointerType: string) {
  const init = { bubbles: true, composed: true, pointerId: 3, pointerType, button: 0 };
  target.dispatchEvent(new PointerEvent(type, init));
}

describe("a button's press", () => {
  test("a finger's press runs nothing until its release", () => {
    const { button, runs } = countingButton();
    pointer(button, "pointerdown", "touch");
    expect(runs.n).toBe(0);
    pointer(button, "pointerup", "touch");
    expect(runs.n).toBe(1);
  });

  test("a cancelled finger press runs nothing", () => {
    const { button, runs } = countingButton();
    pointer(button, "pointerdown", "touch");
    pointer(button, "pointercancel", "touch");
    pointer(window, "pointercancel", "touch");
    pointer(button, "pointerup", "touch");
    expect(runs.n).toBe(0);
  });

  test("a mouse's press runs at once, and its release does not run it again", () => {
    const { button, runs } = countingButton();
    pointer(button, "pointerdown", "mouse");
    expect(runs.n).toBe(1);
    pointer(button, "pointerup", "mouse");
    expect(runs.n).toBe(1);
  });
});
