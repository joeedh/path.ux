import { afterEach, beforeEach, describe, expect, test } from "vitest";
import cconst from "../scripts/config/const";
import { KeyboardViewport, scrollAboveKeyboard } from "../scripts/screen/keyboard_viewport";

// D4: while a text field has focus, the screen keeps its height, so an on-screen keyboard does not
// relayout it; the field is scrolled above the keyboard inside its own area

// vitest resolves the "auto" switch to the desktop
beforeEach(() => {
  cconst.mobile = true;
});

afterEach(() => {
  cconst.mobile = "auto";
  document.body.innerHTML = "";
});

function focusField() {
  const input = document.createElement("input");
  input.type = "text";
  document.body.appendChild(input);
  input.focus();
  return input;
}

describe("KeyboardViewport", () => {
  test("a height change while a field has focus waits, and is applied after the blur", async () => {
    const keyboard = new KeyboardViewport();
    expect(keyboard.sizeFor(400, 800)).toEqual([400, 800]);

    const input = focusField();
    expect(keyboard.sizeFor(400, 500)).toEqual([400, 800]);

    let relaid = 0;
    keyboard.listen(() => relaid++);
    input.blur();
    await new Promise((accept) => setTimeout(accept, 0));
    expect(relaid).toBe(1);
    expect(keyboard.sizeFor(400, 500)).toEqual([400, 500]);
    keyboard.unlisten();
  });

  test("a width change is applied at once, focus or not", () => {
    const keyboard = new KeyboardViewport();
    keyboard.sizeFor(400, 800);
    focusField();
    expect(keyboard.sizeFor(800, 400)).toEqual([800, 400]);
  });

  test("on the desktop a height change is applied at once while a field has focus", () => {
    cconst.mobile = false;
    const keyboard = new KeyboardViewport();
    keyboard.sizeFor(400, 800);
    focusField();
    expect(keyboard.sizeFor(400, 500)).toEqual([400, 500]);
  });

  test("a rotation with the keyboard up, then the keyboard closing, gives the height back", () => {
    const keyboard = new KeyboardViewport();
    keyboard.sizeFor(400, 800);
    focusField();
    expect(keyboard.sizeFor(400, 500)).toEqual([400, 800]);
    // rotated with the keyboard still up: the new width comes with a short height
    expect(keyboard.sizeFor(800, 150)).toEqual([800, 150]);
    // the keyboard closes and the field keeps the focus
    expect(keyboard.sizeFor(800, 400)).toEqual([800, 400]);
  });

  test("with no field focused a height change is applied at once", () => {
    const keyboard = new KeyboardViewport();
    keyboard.sizeFor(400, 800);
    expect(keyboard.sizeFor(400, 500)).toEqual([400, 500]);
  });
});

describe("scrollAboveKeyboard", () => {
  const original = window.visualViewport;
  afterEach(() => {
    Object.defineProperty(window, "visualViewport", { value: original, configurable: true });
  });

  test("scrolls the field's own area until the field is above the keyboard", () => {
    Object.defineProperty(window, "visualViewport", {
      value       : { offsetTop: 0, height: 300 },
      configurable: true,
    });
    const area = document.createElement("div");
    area.style.overflowY = "auto";
    Object.defineProperty(area, "scrollHeight", { value: 1000 });
    Object.defineProperty(area, "clientHeight", { value: 600 });
    const field = document.createElement("input");
    field.getBoundingClientRect = () => ({ top: 480, bottom: 500 }) as DOMRect;
    area.appendChild(field);
    document.body.appendChild(area);

    scrollAboveKeyboard(field);
    expect(area.scrollTop).toBe(208);
  });
});
