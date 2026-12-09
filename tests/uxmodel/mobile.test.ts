import { describe, expect, it } from "vitest";
import { check, reportText, rulesFor } from "../../scripts/uxmodel/check";
import { rulesText, schemaText } from "../../scripts/uxmodel/emit";
import { makeDiagramApp } from "../../scripts/uxmodel/mockapps/diagram";
import { makeTouchDiagramApp } from "../../scripts/uxmodel/mockapps/diagram_touch";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../scripts/uxmodel/mockapps/notes";
import { toTouch, transformText } from "../../scripts/uxmodel/transform";
import { Selection } from "../../scripts/uxmodel/library";
import { keymap, tool, type EditorBuilder } from "../../scripts/uxmodel/mockhost/host";
import { state } from "../../scripts/uxmodel/predicate";
import { kind, orderedSet, ref } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe } from "./probe";

const touch = { minTarget: 44, maxToolButtons: 5 };

describe("mobile test: the desktop diagram editor under touch rules", () => {
  it("records the transformation and what the unchanged app fails", async () => {
    const { app } = makeDiagramApp();
    const { rules, log } = toTouch(rulesFor(app.model, "desktop", houseRules), touch);
    const findings = check(app.model, rules);
    const failing = findings.filter((finding) => finding.status === "violated");

    const text = [transformText(log), rulesText(rules), reportText(failing)].join("\n\n");
    await expect(text + "\n").toMatchFileSnapshot("./views/diagram.touch-before.txt");
  });

  it("fails for five different reasons", () => {
    const { app } = makeDiagramApp();
    const { rules } = toTouch(rulesFor(app.model, "desktop", houseRules), touch);
    const violated = listed(check(app.model, rules), "violated");
    const count = (text: string) => violated.filter((line) => line.includes(text)).length;

    expect(count("pixels on its shorter side")).toBe(21);
    expect(count("touch.toolbar-fits")).toBe(1);
    expect(count("no touch event that restores")).toBe(2);
    expect(count("on the press itself")).toBe(2);
    expect(violated.filter((line) => line.includes("can fire with touch input"))).toEqual([
      "house.machines-sound: no row that does toggle can fire with touch input",
      "house.machines-sound: no row that does restore can fire with touch input",
    ]);
    // the desktop waiver for place_shape needs a new judgement before it excuses anything
    expect(count("needs a new judgement for touch input")).toBe(1);
    expect(violated).toHaveLength(29);
  });

  it("still passes the desktop rules it was written for", () => {
    const { app } = makeDiagramApp();
    const findings = check(app.model, rulesFor(app.model, "desktop", houseRules));
    expect(listed(findings, "violated")).toEqual([]);
  });
});

describe("mobile test: the reworked copy", () => {
  it("passes the touch rules", async () => {
    const { app } = makeTouchDiagramApp();
    const { rules } = toTouch(rulesFor(app.model, "desktop", houseRules), touch);
    const findings = check(app.model, rules);
    expect(listed(findings, "violated")).toEqual([]);

    const text = [schemaText(app.model), reportText(findings)].join("\n\n");
    await expect(text + "\n").toMatchFileSnapshot("./views/diagram.touch-after.txt");
  });

  it("offers every command by touch alone", () => {
    const { app } = makeTouchDiagramApp();
    const { rules } = toTouch(
      {
        name : "reach",
        rules: [
          {
            kind    : "route",
            id      : "reach.by-touch",
            why     : "With no keyboard, a command with only a hotkey does not exist.",
            commands: { all: true },
            anyOf   : ["button", "menu", "gesture"],
          },
        ],
      },
      touch
    );
    expect(listed(check(app.model, rules), "violated")).toEqual([]);
  });

  it("taps to pick, holds to add, drags to move, and can call each of them off", () => {
    const { app, doc, canvas } = makeTouchDiagramApp();
    const { rules } = toTouch(rulesFor(app.model, "desktop", houseRules), touch);
    const touchAt = (name: string, event: object = {}) => app.pointer(canvas.view, name, event);
    doc.add("rect");
    doc.add("ellipse");

    touchAt("press", { shape: "s1" });
    expect([...doc.selection]).toEqual([]);
    touchAt("release", { shape: "s1" });
    expect([...doc.selection]).toEqual(["s1"]);

    touchAt("press", { shape: "s2" });
    touchAt("hold", { shape: "s2" });
    touchAt("release", { shape: "s2" });
    expect([...doc.selection]).toEqual(["s1", "s2"]);

    touchAt("press", { shape: "s1" });
    touchAt("move", { dx: 7 });
    expect(doc.shapes.get("s2")?.x).toBe(7);
    touchAt("release", { overCancelZone: true });
    expect(doc.shapes.get("s2")?.x).toBe(0);

    touchAt("press", { shape: "s2" });
    touchAt("move", { dx: 4 });
    touchAt("cancel");
    expect(doc.shapes.get("s2")?.x).toBe(0);

    // a long press that the system takes away leaves the selection as it was
    touchAt("press", { shape: "s1" });
    touchAt("hold", { shape: "s1" });
    expect([...doc.selection]).toEqual(["s2"]);
    touchAt("cancel");
    expect([...doc.selection]).toEqual(["s1", "s2"]);

    // a touch on empty space clears the selection when it lifts, and not when it is taken away
    touchAt("press");
    touchAt("cancel");
    expect([...doc.selection]).toEqual(["s1", "s2"]);
    touchAt("press");
    touchAt("release");
    expect([...doc.selection]).toEqual([]);

    app.click("canvas/open:canvas.menu.draw");
    app.click("canvas.menu.draw/cmd:diagram.draw_rect");
    touchAt("press");
    touchAt("cancel");
    expect(doc.shapes.size).toBe(2);
    touchAt("press");
    touchAt("release");
    expect(doc.shapes.size).toBe(3);
    app.click("canvas/cmd:diagram.exit_draw");
    expect(doc.mode.tag).toBe("Select");

    const fromTrace = check(app.model, rules, { trace: app.trace }).filter(
      (finding) => finding.tier === "trace"
    );
    expect(listed(fromTrace, "violated")).toEqual([]);
    // place_shape declares no writes, so nothing held it to a list, and the gesture's handlers
    // declare none either
    expect(listed(fromTrace, "unverified")).toEqual([
      "conformance.declared-change: input 1 (pointer release canvas/surface:view): doc.selection, doc.active changed, and the handler pick of canvas.pick declares no writes",
      "conformance.declared-change: input 3 (pointer hold canvas/surface:view): doc.selection, doc.active changed, and the handler toggle of canvas.pick declares no writes",
      "conformance.declared-change: input 12 (pointer hold canvas/surface:view): doc.selection changed, and the handler toggle of canvas.pick declares no writes",
      "conformance.declared-change: input 13 (pointer cancel canvas/surface:view): doc.selection changed, and the handler restore of canvas.pick declares no writes",
      "conformance.writes: declares no writes, so what it changed in 1 recorded input(s) was not checked",
    ]);
    expect(listed(fromTrace, "observed")).toContain(
      "touch.quiet-press: 9 press(es) were recorded, and none changed declared state"
    );
  });

  it("still serves a mouse and a keyboard", () => {
    const { app, doc, canvas } = makeTouchDiagramApp();
    const desktop = rulesFor(app.model, "desktop", houseRules);
    expect(listed(check(app.model, desktop), "violated")).toEqual([]);
    doc.add("rect");
    doc.add("ellipse");

    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "release", { shape: "s1" });
    app.pointer(canvas.view, "press", { shape: "s2" });
    app.pointer(canvas.view, "release", { shape: "s2", shift: true });
    expect([...doc.selection]).toEqual(["s1", "s2"]);

    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 9 });
    app.pressKey("Escape");
    expect(doc.shapes.get("s1")?.x).toBe(0);

    app.pointer(canvas.view, "press", { shape: "s1", button: "right" });
    expect([...doc.selection]).toEqual(["s1", "s2"]);

    const fromTrace = check(app.model, desktop, { trace: app.trace }).filter(
      (finding) => finding.tier === "trace"
    );
    expect(listed(fromTrace, "violated")).toEqual([]);
  });

  it("reports the unchanged editor's press when a trace shows it changing the selection", () => {
    const { app, doc, canvas } = makeDiagramApp();
    const { rules } = toTouch(rulesFor(app.model, "desktop", houseRules), touch);
    doc.add("rect");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "release", { shape: "s1" });

    const findings = check(app.model, rules, { trace: app.trace });
    expect(
      listed(findings, "violated").filter((line) => line.includes("the press changed"))
    ).toEqual(["touch.quiet-press: the press changed doc.selection, doc.active"]);
  });
});

describe("mobile test: what the transformation could not decide", () => {
  it("hands the notes app's keyboard-shaped rules to a person", () => {
    const { app } = makeNotesApp();
    const { log } = toTouch(rulesFor(app.model, "desktop", houseRules), touch);
    expect(log.filter((entry) => entry.action === "judgement").map((entry) => entry.rule)).toEqual([
      "house.select-all-key",
      "house.select-none-key",
      "Searchable.has-a-field@list",
      "Modal.leave.route@page",
      "Modal.escape-leaves@page",
    ]);
  });

  it("never lowers what a desktop rule already asks for", () => {
    const strict = toTouch(
      {
        name : "strict",
        rules: [
          { kind: "min-target", id: "size", why: "test", min: 48 },
          { kind: "max-controls", id: "few", why: "test", role: "tool-button", max: 3 },
        ],
      },
      touch
    );
    expect(strict.rules.rules.slice(0, 2)).toEqual([
      { kind: "min-target", id: "size", why: "test", min: 48 },
      { kind: "max-controls", id: "few", why: "test", role: "tool-button", max: 3 },
    ]);
    expect(strict.log.map((entry) => `${entry.rule}: ${entry.action}`)).toEqual([
      "size: kept",
      "few: kept",
      "touch.quiet-press: added",
    ]);
  });
});

describe("mobile test: rules that pull against each other", () => {
  it("reports a selection action that moved into a menu in one editor only", () => {
    const Row = kind("TouchRow");
    const rows = state("touch.rows", orderedSet(ref(Row)));
    const All = tool({ id: "touch.all", name: "All", run: () => {} });
    const None = tool({ id: "touch.none", name: "None", run: () => {} });
    const claim = (ux: EditorBuilder<null>) =>
      ux.implement(Selection, {
        kind   : Row,
        state  : { items: rows },
        actions: { selectAll: All, selectNone: None },
      });
    const keys = (id: string) => [keymap(id, [["ctrl+A", All]])];

    const app = appOf(
      null,
      new Probe<null>("canvas", keys("canvas"), (ux) => {
        ux.toolbar().tool(None);
        ux.menu("select", "Select").tool(All);
        claim(ux);
      }),
      new Probe<null>("outline", keys("outline"), (ux) => {
        ux.toolbar().tool(All).tool(None);
        claim(ux);
      })
    );
    const desktop = rulesFor(app.model, "desktop", houseRules);
    expect(listed(check(app.model, desktop), "violated")).toEqual([]);

    const moved = check(app.model, toTouch(desktop, { minTarget: 20, maxToolButtons: 5 }).rules);
    expect(listed(moved, "violated")).toEqual([
      "house.select-all-key: editors share no kind of route: canvas: menu; outline: button",
    ]);
  });
});
