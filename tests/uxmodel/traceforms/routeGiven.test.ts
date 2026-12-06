// A route result names the handler declarations only of the routes its verdict read
import { describe, expect, it } from "vitest";

import { check, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule, type Via } from "../../../scripts/uxmodel/model";
import { state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const mark = state("rg.mark", bool);

const route = (anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${anyOf.join("-")}`,
  why     : "probe",
  commands: { ids: ["act"] },
  anyOf,
});

/** An app whose command act runs only at the end of a drag, whose handler h declares its writes. */
function dragOnly(button = false) {
  const doc = { mark: false };
  const Act = tool({ id: "act", name: "Act", writes: [], run: () => {} });
  const def = machine(
    "m",
    "idle",
    [
      row("idle", "press", "dragging", { does: "h" }),
      row("dragging", "release", "idle", { command: Act.id }),
      row("dragging", "key:Escape", "idle", { restores: true }),
    ],
    undefined,
    { h: [mark] }
  );
  return appOf(
    doc,
    new Probe("ed", [keymap("km", [])], (ux) => {
      ux.state(mark, () => doc.mark);
      if (button) {
        ux.toolbar().tool(Act);
      }
      ux.surface("view", {
        facts   : () => new Map(),
        machines: [[def, { h: () => void (doc.mark = true) }]],
      });
    })
  );
}

const given = (found: readonly Finding[], rule: string) =>
  found.find((f) => f.rule === rule)?.given ?? [];

describe("a route rule's given", () => {
  it("names no handler declaration where the verdict read no gesture", () => {
    const app = dragOnly();
    const rules = [route(["menu", "button"]), route(["gesture"])];
    const found = check(app.model, { name: "t", rules }, {});
    expect(found.find((f) => f.rule === "route.menu-button")?.status).toBe("violated");
    expect(given(found, "route.menu-button")).toEqual([]);
    // the gesture's own verdict walked the path that h's declaration describes
    expect(found.find((f) => f.rule === "route.gesture")?.status).toBe("proved");
    expect(given(found, "route.gesture")).toContain("handler-writes:m.h");
  });

  it("names none where a wanted route other than the gesture proves it", () => {
    const app = dragOnly(true);
    const found = check(app.model, { name: "t", rules: [route(["button", "gesture"])] }, {});
    expect(found.find((f) => f.rule === "route.button-gesture")?.status).toBe("proved");
    expect(given(found, "route.button-gesture")).toEqual([]);
  });
});
