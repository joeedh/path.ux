import { describe, expect, test } from "vitest";
import { deepElements, startApp } from "./app";
import { Editor } from "../../scripts/simple/editor";
import { AreaFlags, type Area } from "../../scripts/screen/ScreenArea";
import cconst from "../../scripts/config/const";

// L1 of the touch shell plan: an area with no header

/** An editor whose class asks for no header. */
class HeaderlessEditor extends Editor {
  static define() {
    return {
      tagname : "no-header-test-x",
      areaname: "no_header_test",
      uiname  : "Headerless",
      flag    : AreaFlags.NO_HEADER,
    };
  }
}
Editor.register(HeaderlessEditor);

/** The help pickers and note frames drawn inside `area`. */
function headerParts(area: Area) {
  return deepElements(area.shadowRoot!).filter(
    (el) => el.tagName.includes("HELP-PICKER") || el.tagName.includes("NOTEFRAME")
  );
}

describe("NO_HEADER", () => {
  test("set by define(), the area builds no header and no help picker", () => {
    cconst.mobile = true;
    const state = startApp(true);
    const sarea = state.screen!.sareas[0];
    sarea.switchEditor(HeaderlessEditor);
    const area = sarea.area!;

    expect(area.header).toBeDefined();
    expect(area.header!.isConnected).toBe(false);
    expect(area.helppicker).toBeUndefined();
    expect(headerParts(area)).toEqual([]);
    expect(area.getBarHeight()).toBe(0);
  });

  test("setNoHeader on a built area takes its header away, and gives it back", () => {
    cconst.mobile = true;
    const state = startApp(true);
    const area = state.screen!.sareas[0].area!;
    const old = area.header!;
    expect(old.isConnected).toBe(true);
    expect(headerParts(area).length).toBeGreaterThan(0);

    area.setNoHeader(true);
    expect(area.flag & AreaFlags.NO_HEADER).toBeTruthy();
    expect(old.isConnected).toBe(false);
    expect(area.header!.isConnected).toBe(false);
    expect(headerParts(area)).toEqual([]);

    area.setNoHeader(false);
    expect(area.flag & AreaFlags.NO_HEADER).toBeFalsy();
    expect(area.header!.isConnected).toBe(true);
    expect(area.helppicker).toBeDefined();
  });

  test("on a docked layout, the tab bar survives the header going and coming back", () => {
    const state = startApp(false);
    const sarea = state.screen!.sareas[0];
    const area = sarea.area!;
    const switcher = sarea.switcher!;
    expect(switcher.isConnected).toBe(true);

    area.setNoHeader(true);
    expect(switcher.isConnected).toBe(false);
    area.setNoHeader(false);
    expect(sarea.switcher).toBe(switcher);
    expect(switcher.isConnected).toBe(true);
  });
});
