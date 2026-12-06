import { describe, expect, test } from "vitest";

import { HotKey, KeyMap } from "../../scripts/path-controller/util/simple_events";
import { normalizeChord } from "../../scripts/uxmodel/keys";
import {
  hotkeyChord,
  keymapId,
  readAreaKeymaps,
  readKeymap,
} from "../../scripts/uxadapter/keymaps";
import type { KeymapRead } from "../../scripts/uxadapter/types";

describe("a hotkey's chord", () => {
  test("is spelled as normalizeChord spells it", () => {
    expect(hotkeyChord(new HotKey("Z", ["ctrl"], "app.undo()"))).toBe("ctrl+Z");
    expect(hotkeyChord(new HotKey("Z", ["shift", "ctrl"], "app.redo()"))).toBe("ctrl+shift+Z");
    expect(hotkeyChord(new HotKey("Delete", [], "shape.delete()"))).toBe("Delete");
    expect(hotkeyChord(new HotKey("[", [], "brush.step_radius(dir=-1)"))).toBe("[");
  });

  test("reads modifiers as KeyMap.handle does", () => {
    const hotkey = new HotKey("A", ["CTRL", "ctrl"], "x()");
    expect(hotkeyChord(hotkey)).toBe("ctrl+A");
    hotkey.mods = ["command" as never];
    expect(hotkeyChord(hotkey)).toBe("meta+A");
  });

  test("compares equal with the same chord written another way", () => {
    const chord = hotkeyChord(new HotKey("N", ["shift", "ctrl"], "layer.add(type='RASTER')"));
    expect(chord).toBe(normalizeChord("Shift+ctrl+n"));
  });
});

describe("a keymap", () => {
  test("is named by its pathid, or else by its owner", () => {
    expect(keymapId(new KeyMap([], "toolmode.paint"), "paint_canvas")).toBe("toolmode.paint");
    expect(keymapId(new KeyMap([]), "paint_canvas")).toBe("paint_canvas.keymap");
  });

  test("gives its bindings in order, with command ids and no suffixes", () => {
    const keymap = new KeyMap([
      new HotKey("Z", ["ctrl"], "app.undo()"),
      new HotKey("U", [], "layer.move(dir=1)|Up"),
      new HotKey("D", [], "layer.move(dir=-1)"),
    ]);
    expect(readKeymap("k", keymap)).toEqual({
      id      : "k",
      bindings: [
        { chord: "ctrl+Z", command: "app.undo()" },
        { chord: "U", command: "layer.move(dir=1)" },
        { chord: "D", command: "layer.move(dir=-1)" },
      ],
    });
  });

  test("a callback hotkey gives a binding with no command", () => {
    const keymap = new KeyMap([new HotKey("Q", [], () => {})]);
    expect(readKeymap("k", keymap).bindings).toEqual([{ chord: "Q" }]);
  });
});

describe("the keymaps of one editor in one state", () => {
  test("two with no pathid are told apart, and the second is not lost", () => {
    const into = new Map<string, KeymapRead>();
    const issues: string[] = [];
    const ids = readAreaKeymaps(
      "paint mode",
      "canvas",
      [new KeyMap([new HotKey("A", [], "a()")]), new KeyMap([new HotKey("B", [], "b()")])],
      into,
      issues
    );
    expect(ids).toEqual(["canvas.keymap", "canvas.keymap#2"]);
    expect(into.get("canvas.keymap#2")?.bindings).toEqual([{ chord: "B", command: "b()" }]);
    expect(issues).toEqual([
      "in paint mode, canvas returns two keymaps named canvas.keymap; one is read as canvas.keymap#2",
    ]);
  });

  test("two areas that give one name different bindings are reported", () => {
    const into = new Map<string, KeymapRead>();
    const issues: string[] = [];
    readAreaKeymaps("s", "canvas", [new KeyMap([new HotKey("A", [], "a()")])], into, issues);
    readAreaKeymaps("s", "canvas", [new KeyMap([new HotKey("A", [], "a()")])], into, issues);
    expect(issues).toEqual([]);
    readAreaKeymaps("s", "canvas", [new KeyMap([new HotKey("C", [], "c()")])], into, issues);
    expect(issues).toEqual(["in s, two keymaps named canvas.keymap bind different keys"]);
  });
});
