import { afterEach, expect, test } from "vitest";

import "../scripts/pathux";
import { TextBox } from "../scripts/widgets/ui_textbox";

// The theme's textbox InputBorderWidth is the width of the border round the input inside a text
// box. Unset it is the box's own border-width, so the box draws two borders

afterEach(() => {
  document.body.innerHTML = "";
});

function bordersOf(input?: number) {
  const box = document.createElement("textbox-x") as TextBox;
  document.body.appendChild(box);
  box.overrideDefault("border-width", 1);
  if (input !== undefined) {
    box.overrideDefault("InputBorderWidth", input);
  }
  box.setCSS();
  return [box.style.borderTopWidth, box.dom.style.borderTopWidth];
}

test("a text box and its input draw the same border by default", () => {
  expect(bordersOf()).toEqual(["1px", "1px"]);
});

test("InputBorderWidth 0 leaves the box's border alone", () => {
  expect(bordersOf(0)).toEqual(["1px", "0px"]);
});
