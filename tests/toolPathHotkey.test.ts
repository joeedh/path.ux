import { describe, expect, test } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import { HotKey, KeyMap } from "../scripts/path-controller/util/simple_events";

// DataAPI.getToolPathHotkey: which keymaps a menu row's hotkey text is looked up in

function keymap(...hotkeys: HotKey[]) {
  const map = new KeyMap();
  for (const hk of hotkeys) {
    map.add(hk);
  }
  return map;
}

/** A screen of one area, holding `areaKeys`, with `screenKeys` on the screen itself. */
function contextWith(areaKeys: KeyMap, screenKeys: KeyMap) {
  class Area {
    static getActiveArea() {
      return undefined;
    }
    getKeyMaps() {
      return [areaKeys];
    }
  }

  return { screen: { sareas: [{ area: new Area() }], keymap: screenKeys } };
}

describe("getToolPathHotkey", () => {
  test("finds a key an area binds", () => {
    const api = new DataAPI();
    const ctx = contextWith(keymap(new HotKey("D", ["ctrl"], "shape.duplicate()")), keymap());

    expect(api.getToolPathHotkey(ctx as never, "shape.duplicate()")).toBe(
      new HotKey("D", ["ctrl"], "").buildString()
    );
  });

  test("finds a key the screen binds when no area does", () => {
    const api = new DataAPI();
    const ctx = contextWith(keymap(), keymap(new HotKey("S", ["ctrl"], "app.save()")));

    expect(api.getToolPathHotkey(ctx as never, "app.save()")).toBe(
      new HotKey("S", ["ctrl"], "").buildString()
    );
  });

  test("an area's key wins over the screen's for the same command", () => {
    const api = new DataAPI();
    const ctx = contextWith(
      keymap(new HotKey("E", ["alt"], "app.save()")),
      keymap(new HotKey("S", ["ctrl"], "app.save()"))
    );

    expect(api.getToolPathHotkey(ctx as never, "app.save()")).toBe(
      new HotKey("E", ["alt"], "").buildString()
    );
  });

  test("a command no keymap binds has no key", () => {
    const api = new DataAPI();
    const ctx = contextWith(keymap(), keymap());

    expect(api.getToolPathHotkey(ctx as never, "app.open()")).toBeUndefined();
  });
});

describe("HotKey.buildString", () => {
  test("joins every part of a chord with a plus, however many modifiers it has", () => {
    expect(new HotKey("N", [], "").buildString()).toBe("N");
    expect(new HotKey("N", ["ctrl"], "").buildString()).toBe("Ctrl+N");
    expect(new HotKey("N", ["ctrl", "shift"], "").buildString()).toBe("Ctrl+Shift+N");
    expect(new HotKey("G", ["CTRL", "alt", "Shift"], "").buildString()).toBe("Ctrl+Alt+Shift+G");
  });
});
