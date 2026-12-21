import { afterEach, beforeAll, expect, test } from "vitest";

import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import { theme, type ThemeRecord } from "../scripts/core/ui_theme";
import type { IconButton } from "../scripts/widgets/ui_widgets";

// An icon button's border width from the theme reaches CSS with a unit, as CSS drops a bare number

beforeAll(() => {
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

const record = () => theme.iconbutton as ThemeRecord;
const keys = ["border-width", "border-style", "border-color"];
const held: Record<string, ThemeRecord[string] | undefined> = {};

afterEach(() => {
  for (const key of keys) {
    if (held[key] === undefined) {
      delete record()[key];
    } else {
      record()[key] = held[key];
    }
  }
  document.body.innerHTML = "";
});

function borderFor(width: unknown) {
  for (const key of keys) {
    held[key] = record()[key];
  }
  record()["border-width"] = width as ThemeRecord[string];
  record()["border-style"] = "solid";
  record()["border-color"] = "black";
  const button = UIBase.createElement("iconbutton-x") as IconButton;
  document.body.appendChild(button);
  button.setCSS();
  return button.style.border;
}

test("a number gains px", () => {
  expect(borderFor(3)).toContain("3px");
});

test("a width with a unit is kept", () => {
  expect(borderFor("0.5em")).toContain("0.5em");
});
