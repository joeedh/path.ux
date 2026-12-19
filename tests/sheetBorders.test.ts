import { describe, expect, test } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import { ScreenBorder, ScreenVert } from "../scripts/screen/FrameManager_mesh";
import type { ScreenAreaAny } from "../scripts/screen/ScreenArea";

// A screen border that only sheets own is not drawn, so a closed sheet leaves no bar behind it;
// one an ordinary area shares still is

/** A horizontal border across 380 px, owned by `sareas`. */
function border(sareas: object[]) {
  const b = UIBase.createElement(ScreenBorder.define().tagname) as ScreenBorder;
  b.v1 = new ScreenVert([0, 190]);
  b.v2 = new ScreenVert([380, 190]);
  b.sareas = sareas as ScreenAreaAny[];
  b.setCSS();
  return b;
}

describe("a sheet's screen borders", () => {
  test("a border only a sheet owns is hidden", () => {
    expect(border([{ sheet: {} }]).style.visibility).toBe("hidden");
  });

  test("a border a sheet shares with an ordinary area is drawn", () => {
    expect(border([{ sheet: {} }, {}]).style.visibility).toBe("");
  });

  test("an ordinary area's border is drawn", () => {
    expect(border([{}]).style.visibility).toBe("");
  });
});
