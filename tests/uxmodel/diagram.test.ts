import { describe, expect, it } from "vitest";
import { check, count, reportText, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { rulesText, schemaText, snapshotText } from "../../scripts/uxmodel/emit";
import { makeDiagramApp, S } from "../../scripts/uxmodel/mockapps/diagram";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";

function withStatus(findings: readonly Finding[], status: Finding["status"]): string[] {
  return findings
    .filter((finding) => finding.status === status)
    .map((finding) => `${finding.rule}: ${finding.subject}`);
}

function find(findings: readonly Finding[], rule: string): Finding {
  const found = findings.find((finding) => finding.rule === rule);
  if (found === undefined) {
    throw new Error(`no finding for ${rule}`);
  }
  return found;
}

describe("diagram app: behaviour", () => {
  it("runs Escape through the drawing keymap before the canvas keymap", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect");
    doc.select(["s1"]);

    app.pressKey("R");
    expect(doc.mode.tag).toBe("Draw");

    app.pressKey("Escape");
    expect(doc.mode.tag).toBe("Select");
    expect(doc.selection.size).toBe(1);

    app.pressKey("Escape");
    expect(doc.selection.size).toBe(0);
    expect(app.trace.map((event) => event.takenBy)).toEqual([
      "keymap canvas",
      "keymap canvas.draw",
      "keymap canvas",
    ]);
  });

  it("gives a focused text field every key", () => {
    const { app, doc, canvas } = makeDiagramApp();
    app.click(canvas.label.node);
    app.pressKey("R");
    app.pressKey("E");

    expect(canvas.label.value).toBe("re");
    expect(doc.mode.tag).toBe("Select");

    app.pressKey("Escape");
    app.pressKey("R");
    expect(doc.mode.tag).toBe("Draw");
  });

  it("falls through to the screen keymap from either editor", () => {
    const { app, doc, outline } = makeDiagramApp();
    doc.add("rect");
    expect(doc.saved).toBe(false);

    app.active = outline;
    app.pressKey("ctrl+s");
    expect(doc.saved).toBe(true);
    expect(app.trace.at(-1)?.takenBy).toBe("keymap screen");
  });

  it("refuses a tool whose precondition is false, with the tool's own sentence", () => {
    const { app } = makeDiagramApp();
    expect(app.click("canvas/cmd:diagram.delete")).toBe(false);
    expect(app.trace.at(-1)?.refusal).toBe("Nothing is selected.");
  });

  it("opens a menu from its opener, and shuts it once a row is pressed", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect");
    const row = "canvas.menu.select/cmd:diagram.select_all";

    expect(app.click(row)).toBe(false);
    app.click("canvas/open:canvas.menu.select");
    expect(app.click(row)).toBe(true);
    expect(doc.selection.size).toBe(1);
    expect(app.click(row)).toBe(false);
  });

  it("selects the shape whose outline row is pressed", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect");
    doc.add("ellipse");

    expect(app.click("outline/item:Shape/s2")).toBe(true);
    expect([...doc.selection]).toEqual(["s2"]);
    expect(app.click("outline/item:Shape/s9")).toBe(false);
  });

  it("moves the selection with a drag and puts it back on Escape", () => {
    const { app, doc, canvas } = makeDiagramApp();
    doc.add("rect");
    doc.add("ellipse");
    doc.select(["s2"]);

    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 5 });
    app.pointer(canvas.view, "move", { dx: 5 });
    expect(doc.shapes.get("s1")?.x).toBe(10);
    expect([...doc.selection]).toEqual(["s1"]);

    // the gesture holds the keyboard, so R does not start a drawing tool
    app.pressKey("R");
    expect(doc.mode.tag).toBe("Select");

    app.pressKey("Escape");
    expect(doc.shapes.get("s1")?.x).toBe(0);
    expect([...doc.selection]).toEqual(["s2"]);
  });

  it("places a shape on a press while a drawing tool is active", () => {
    const { app, doc, canvas } = makeDiagramApp();
    app.pressKey("E");
    app.pointer(canvas.view, "press", {});
    expect([...doc.shapes.values()].map((shape) => shape.type)).toEqual(["ellipse"]);
    expect(app.trace.at(-1)?.takenBy).toBe("machine canvas.draw");
  });
});

describe("diagram app: static checks", () => {
  const { app } = makeDiagramApp();
  const rules = rulesFor(app.model, "desktop", houseRules);
  const findings = check(app.model, rules);

  it("has no violation", () => {
    expect(withStatus(findings, "violated")).toEqual([]);
  });

  it("reports the one waiver with its reason", () => {
    expect(withStatus(findings, "waived")).toEqual([
      "house.every-command-is-visible: diagram.place_shape",
    ]);
    expect(find(findings, "house.every-command-is-visible").status).toBe("proved");
  });

  it("proves the guarantees whose tools state a closed precondition", () => {
    const direct = find(findings, "canvas.delete-works-on-a-selection");
    expect(direct.status).toBe("proved");
    expect(direct.given).toBeUndefined();
    expect(find(findings, "canvas.no-placing-outside-a-drawing-tool").status).toBe("proved");
  });

  it("names the invariant a proof rests on", () => {
    const withoutProtocol = check(app.model, { name: "bare", rules: app.model.guarantees });
    const bare = find(withoutProtocol, "canvas.select-all-works-on-a-selection");
    expect(bare.status).toBe("violated");
    expect(bare.message).toBe("not enabled when doc.selection = {1 element}, doc.shapes = {}");

    const proved = find(findings, "canvas.select-all-works-on-a-selection");
    expect(proved.status).toBe("proved");
    expect(proved.given).toEqual([
      "Selection.active-is-selected@canvas",
      "Selection.items-exist@canvas",
    ]);
  });

  it("leaves a guarantee over an opaque check unverified", () => {
    const paste = find(findings, "canvas.paste-works-with-a-clipboard");
    expect(paste.status).toBe("unverified");
    expect(paste.tier).toBe("static");
  });

  it("agrees that both editors use one key for each selection action", () => {
    expect(find(findings, "house.select-all-key").message).toBe("2 editor(s) agree on ctrl+A");
    expect(find(findings, "house.select-none-key").message).toBe("2 editor(s) agree on Escape");
  });

  it("proves both machines sound and every press declared", () => {
    expect(withStatus(findings, "proved")).toEqual(
      expect.arrayContaining([
        "house.machines-sound: canvas.draw",
        "house.machines-sound: canvas.pick",
        "house.press-covered: canvas/surface:view",
        "house.surfaces-declared: canvas/surface:view",
      ])
    );
  });
});

describe("diagram app: snapshot checks", () => {
  it("observes the opaque guarantee once the app is in a state it speaks about", () => {
    const { app, doc } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.add("rect");
    doc.select(["s1"]);

    const before = check(app.model, rules, { snapshot: app.snapshot() });
    expect(find(before, "canvas.paste-works-with-a-clipboard").status).toBe("unverified");

    app.pressKey("ctrl+C");
    const after = check(app.model, rules, { snapshot: app.snapshot() });
    expect(find(after, "canvas.paste-works-with-a-clipboard").status).toBe("observed");
  });

  it("withdraws a proof when the snapshot breaks the invariant it rests on", () => {
    const { app, doc } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.add("rect");
    doc.select(["s1"]);
    doc.shapes.delete("s1");

    const findings = check(app.model, rules, { snapshot: app.snapshot() });
    expect(find(findings, "Selection.items-exist@canvas").status).toBe("violated");
    const dependent = find(findings, "canvas.select-all-works-on-a-selection");
    expect(dependent.status).toBe("unverified");
    expect(dependent.message).toContain("which the evidence breaks");
  });

  it("catches a value that does not fit its declared type", () => {
    const { app, doc } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.mode = { tag: "Erase" };

    const findings = check(app.model, rules, { snapshot: app.snapshot() });
    const bad = findings.find(
      (finding) => finding.rule === "house.valid-state" && finding.subject === S.mode.path
    );
    expect(bad?.status).toBe("violated");
    expect(bad?.message).toBe("Erase is not a tag of ToolMode");
  });

  it("leaves out the rows of a shut menu, and marks a refusing tool's button disabled", () => {
    const { app } = makeDiagramApp();
    const snapshot = app.snapshot();

    // review 10: a snapshot lists a control only while its scope is shown
    expect(snapshot.nodes.has("canvas.menu.edit/cmd:diagram.copy")).toBe(false);
    expect(snapshot.nodes.get("canvas/cmd:diagram.delete")).toEqual({
      present: true,
      enabled: false,
      refusal: "Nothing is selected.",
    });
  });
});

describe("diagram app: trace checks", () => {
  it("finds a whole session conforming to the declarations", () => {
    const { app, doc, canvas } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.add("rect");
    doc.add("ellipse");

    app.pressKey("ctrl+A");
    app.pressKey("ctrl+C");
    app.pressKey("Escape");
    app.pressKey("ctrl+V");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 3 });
    app.pressKey("Escape");
    app.pointer(canvas.view, "press", { shape: "s2", shift: true });
    app.pointer(canvas.view, "press", {});
    app.click("outline/item:Shape/s1");
    app.pressKey("R");
    app.pointer(canvas.view, "press", {});
    app.pressKey("Escape");
    app.click(canvas.label.node);
    app.pressKey("Delete");

    const findings = check(app.model, rules, { trace: app.trace });
    const fromTrace = findings.filter((finding) => finding.tier === "trace");
    expect(withStatus(fromTrace, "violated")).toEqual([]);
    // two commands that ran declare no writes, so nothing held them to a list, and the row
    // handlers that changed state with no command declare none either
    expect(withStatus(fromTrace, "unverified")).toEqual([
      "conformance.declared-change: state",
      "conformance.declared-change: state",
      "conformance.declared-change: state",
      "conformance.writes: diagram.paste",
      "conformance.writes: diagram.place_shape",
    ]);
    expect(fromTrace.map((finding) => finding.rule)).toEqual([
      "conformance.keys",
      "conformance.declared-change",
      "conformance.declared-change",
      "conformance.declared-change",
      "conformance.writes",
      "conformance.writes",
      "conformance.writes",
      "conformance.opaque-reads",
      "conformance.watched",
      "conformance.machines",
      "Selection.active-is-selected@canvas",
      "Selection.items-exist@canvas",
      "Selection.active-is-selected@outline",
      "Selection.items-exist@outline",
      "exclusive-gesture:canvas.pick",
    ]);
    // the key pressed during the drag went to the machine, so nothing else took an input then
    expect(fromTrace.at(-1)?.status).toBe("observed");
  });

  it("catches state that changed outside any input", () => {
    const { app, doc } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.add("rect");
    app.pressKey("ctrl+A");
    doc.mode = { tag: "Draw", shape: "rect" };
    app.pressKey("ctrl+S");

    const findings = check(app.model, rules, { trace: app.trace });
    expect(find(findings, "conformance.declared-change").message).toBe(
      "before input 1 (key ctrl+S): doc.mode changed outside any input"
    );
  });
});

describe("diagram app: emission", () => {
  it("emits the same schema text from two separate builds", () => {
    expect(schemaText(makeDiagramApp().app.model)).toBe(schemaText(makeDiagramApp().app.model));
  });

  it("matches the checked-in model view", async () => {
    const { app, doc } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.add("rect", "a");
    doc.add("ellipse", "b");
    doc.select(["s1"]);

    const snapshot = app.snapshot();
    const text = [
      schemaText(app.model),
      rulesText(rules),
      snapshotText(app.model, snapshot),
      reportText(check(app.model, rules, { snapshot })),
    ].join("\n\n");
    await expect(text + "\n").toMatchFileSnapshot("./views/diagram.uxmodel.txt");
  });

  it("reports counts a reader can scan", () => {
    const { app } = makeDiagramApp();
    const findings = check(app.model, rulesFor(app.model, "desktop", houseRules));
    expect({
      violated  : count(findings, "violated"),
      waived    : count(findings, "waived"),
      unverified: count(findings, "unverified"),
    }).toEqual({ violated: 0, waived: 1, unverified: 7 });
  });
});
