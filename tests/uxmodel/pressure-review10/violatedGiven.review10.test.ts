// Review 10, B: a route refuted only because an invariant keeps its control absent, when the
// evidence breaks that invariant and shows the control present
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

const mode = state("r10m.mode", enumOf("R10MMode", "edit", "view"));
const Save = tool({ id: "r10m.save", name: "Save", run: () => {} });
const rule: (via: "button" | "hotkey") => Rule = (via) => ({
  kind    : "route",
  id      : "rt",
  why     : "",
  commands: { ids: [Save.id] },
  anyOf   : [via],
});

describe("review 10 B7: a route violated only under a broken invariant", () => {
  it("by button, through a control the invariant keeps absent (presence, new)", () => {
    const doc = { mode: "edit" };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.toolbar().tool(Save, { present: eq(mode, "edit") });
        ux.guarantee({ kind: "invariant", id: "inv", why: "", holds: eq(mode, "view") });
      })
    );
    expect(pick(check(app.model, rulesFor(app.model, "t", [rule("button")])), ["rt"])[0]).toMatch(
      /^rt violated/
    );
    const shot = app.snapshot();
    expect(shot.nodes.get(`a/cmd:${Save.id}`)?.present).toBe(true);
    const out = check(app.model, rulesFor(app.model, "t", [rule("button")]), { snapshot: shot });
    expect(pick(out, ["inv"])[0]).toMatch(/^inv violated/);
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt violated/);
  });

  it("by hotkey, through a keymap the invariant keeps off (older)", () => {
    const doc = { mode: "edit" };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [keymap("k", [["S", Save]], eq(mode, "edit"))], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.guarantee({ kind: "invariant", id: "inv", why: "", holds: eq(mode, "view") });
      })
    );
    expect(pick(check(app.model, rulesFor(app.model, "t", [rule("hotkey")])), ["rt"])[0]).toMatch(
      /^rt violated/
    );
    const out = check(app.model, rulesFor(app.model, "t", [rule("hotkey")]), {
      snapshot: app.snapshot(),
    });
    expect(pick(out, ["inv"])[0]).toMatch(/^inv violated/);
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt violated/);
  });
});
