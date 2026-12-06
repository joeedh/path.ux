// Review 9, item 4: a broken assumption or a model problem that names what it concerns
// withdraws only the results that read it; one that cannot be localised withdraws every result
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const flag = state("r9w.flag", bool);
const doc = { flag: true };
const Save = tool({
  id      : "r9w.save",
  name    : "Save",
  requires: eq(flag, true),
  reads   : [flag],
  run     : () => {},
});
const Open = tool({ id: "r9w.open", name: "Open", run: () => {} });
const make = () =>
  appOf(
    doc,
    new Probe<typeof doc>("a", [keymap("a.k", [["S", Save]])], (ux) => {
      ux.state(flag, () => doc.flag);
      ux.toolbar().tool(Save).tool(Open);
    })
  );
const rules: Rule[] = [
  { kind: "enabled", id: "en", why: "", command: Save.id, when: eq(flag, true), expect: true },
  { kind: "unique-keys", id: "uk", why: "" },
  { kind: "min-target", id: "mt", why: "", min: 1 },
];
const statuses = (out: readonly Finding[]) =>
  out.filter((f) => ["en", "uk", "mt"].includes(f.rule)).map((f) => `${f.rule} ${f.status}`);

describe("review 9 item 4: a requires the evidence contradicts", () => {
  it("withdraws the enabled result, and not unique-keys or min-target", () => {
    const app = make();
    const shot = app.snapshot();
    const commands = new Map(shot.commands);
    commands.set(Save.id, { ...commands.get(Save.id)!, enabled: false });
    const out = check(app.model, rulesFor(app.model, "t", rules), {
      snapshot: { ...shot, commands },
    });
    expect(statuses(out)).toEqual(["en unverified", "uk proved", "mt proved"]);
    expect(out.find((f) => f.rule === "en")?.message).toContain(
      "only given conformance.requires, which the evidence breaks"
    );
  });
});

describe("review 9 item 4: a model problem", () => {
  it("about one node withdraws the results that read that node", () => {
    const app = make();
    const open = app.model.nodes.get(`a/cmd:${Open.id}`)!;
    app.model.addNode({ ...open, scope: "nowhere", key: "x" });
    const out = check(app.model, rulesFor(app.model, "t", rules));
    // unique-keys reads the repeated keys and the families, and min-target reads every node
    expect(statuses(out)).toEqual(["en proved", "uk proved", "mt unverified"]);
    expect(out.find((f) => f.rule === "mt")?.message).toContain(
      "but node nowhere/x names the undeclared scope nowhere"
    );
  });

  it("about one machine leaves the results that read no machine", () => {
    const app = make();
    app.model.addMachine(machine("r9w.m", "idle", [row("idle", "key:X", "idle")]));
    expect(app.model.concerns.size).toBe(1);
    const out = check(app.model, rulesFor(app.model, "t", rules));
    expect(statuses(out)).toEqual(["en proved", "uk proved", "mt proved"]);
  });

  it("that cannot be localised, two commands under one id, withdraws every result", () => {
    const app = make();
    app.model.addCommand({ id: Open.id, name: "Other", reads: [], opaque: false });
    const out = check(app.model, rulesFor(app.model, "t", rules));
    expect(statuses(out)).toEqual(["en unverified", "uk unverified", "mt unverified"]);
  });
});
