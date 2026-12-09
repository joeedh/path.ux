import { describe, expect, test } from "vitest";

import { paintOps } from "../../paint/ops/index";
import { PAN_ROWS } from "../../paint/ops/view_ops";
import { VIEW } from "../../paint/ops/written";
import { CANVAS_GESTURES, gestureAvailability } from "../../paint/uxmodel/machines";

// F23: the unsaved flag leaves the view alone, and the tools that leave it alone are marked by
// ViewOp.changesOnlyTheView. The model's declarations say which tools write only view terms

type Writes = Record<string, readonly string[] | undefined>;

/** The view terms, the list the declarations also use to leave doc.unsaved out of a write. */
const VIEW_TERMS = new Set(VIEW);

/** Every term each tool is declared to write, by toolpath, from its own table and the machines. */
function declaredWrites(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (id: string, writes: readonly string[] = []) => {
    const toolpath = id.split("(")[0];
    out.set(toolpath, [...new Set([...(out.get(toolpath) ?? []), ...writes])]);
  };
  for (const cls of paintOps) {
    if (Object.hasOwn(cls, "availability")) {
      const own = (cls as unknown as { availability: Record<string, { writes?: string[] }> })
        .availability;
      for (const [id, entry] of Object.entries(own)) {
        add(id, entry.writes);
      }
    }
  }
  for (const [id, entry] of Object.entries(gestureAvailability())) {
    add(id, entry.writes);
  }
  // the canvas starts a pan itself, not through a row's command, so its writes are the handlers'
  for (const table of CANVAS_GESTURES) {
    for (const row of PAN_ROWS) {
      if (row.does !== undefined) {
        add("view.pan", (table.writes as Writes)[row.does]);
      }
    }
  }
  return out;
}

describe("the view marker", () => {
  test("a tool carries it exactly when every term it is declared to write is a view term", () => {
    const writes = declaredWrites();
    const wrong = paintOps.flatMap((cls) => {
      const statics = cls as unknown as {
        tooldef(): { toolpath: string };
        changesOnlyTheView?: boolean;
      };
      const toolpath = statics.tooldef().toolpath;
      const terms = writes.get(toolpath) ?? [];
      const onlyView = terms.length > 0 && terms.every((t) => VIEW_TERMS.has(t));
      return (statics.changesOnlyTheView === true) === onlyView
        ? []
        : [
            `${toolpath}: marked ${statics.changesOnlyTheView === true}, writes ${terms.join(", ")}`,
          ];
    });
    expect(VIEW_TERMS.has("canvases[n].zoom")).toBe(true);
    expect(wrong).toEqual([]);
  });
});
