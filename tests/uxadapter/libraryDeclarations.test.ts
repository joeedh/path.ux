import { describe, expect, test } from "vitest";

import "../../scripts/pathux";
import { ToolClasses } from "../../scripts/path-controller/toolsys/toolop";
import {
  LIBRARY_EXCLUDED_TERMS,
  libraryAvailability,
  libraryFinishesLater,
  libraryToolSorts,
} from "../../scripts/uxadapter/library_declarations";

// An app that imports path.ux has every tool the library registers, whether or not it uses one.
// The library sorts each, so that an app declares only the tools it runs itself

/** The tool paths path.ux registers on import. The simple framework adds app.undo and the rest when an app starts. */
const registered = ToolClasses.map((cls) => cls.tooldef().toolpath).sort();

describe("the library's tool sorts", () => {
  test("name exactly the tools the library registers on import", () => {
    // a tool added to the library fails here until it is sorted, and a sort for a tool the
    // library dropped fails the read of every app that has it
    expect(libraryToolSorts.map((s) => s.tool).sort()).toEqual(registered);
  });

  test("name each tool once", () => {
    const tools = libraryToolSorts.map((s) => s.tool);
    expect(new Set(tools).size).toBe(tools.length);
  });
});

describe("the other library declarations", () => {
  test("availability and finishes-later name the same two commands", () => {
    expect(Object.keys(libraryAvailability).sort()).toEqual(["app.redo()", "app.undo()"]);
    expect(libraryFinishesLater.map((f) => f.tool).sort()).toEqual(["app.redo", "app.undo"]);
  });

  test("excludes the context members the simple framework adds", () => {
    expect([...LIBRARY_EXCLUDED_TERMS].sort()).toEqual(["activeArea", "last_tool", "toolDefaults"]);
  });
});
