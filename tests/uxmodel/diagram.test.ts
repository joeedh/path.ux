import { describe, expect, it } from "vitest";
import { check, count, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { rulesText, schemaText, snapshotText } from "../../scripts/uxmodel/emit";
import { makeDiagramApp, S } from "../../scripts/uxmodel/mockapps/diagram";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";

function violations(findings: readonly Finding[]): string[] {
  return findings
    .filter((finding) => finding.status === "violated")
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

  it("does not press a menu row while its menu is shut", () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect");

    expect(app.click("canvas.menu.select/cmd:diagram.select_all")).toBe(false);
    app.openPopup("canvas.menu.select");
    expect(app.click("canvas.menu.select/cmd:diagram.select_all")).toBe(true);
    expect(doc.selection.size).toBe(1);
  });
});

describe("diagram app: static checks", () => {
  const { app } = makeDiagramApp();
  const rules = rulesFor(app.model, "desktop", houseRules);
  const findings = check(app.model, rules);

  it("finds the three commands that only a hotkey reaches", () => {
    expect(violations(findings)).toEqual([
      "house.every-command-is-visible: diagram.exit_draw",
      "house.every-command-is-visible: diagram.place_shape",
      "house.every-command-is-visible: diagram.save",
    ]);
  });

  it("proves the guarantees whose tools state a closed precondition", () => {
    expect(find(findings, "canvas.delete-works-on-a-selection").status).toBe("proved");
    expect(find(findings, "canvas.no-placing-outside-a-drawing-tool").status).toBe("proved");
  });

  it("uses the Selection invariant to prove a guarantee the precondition alone does not give", () => {
    const withoutProtocol = check(app.model, { name: "bare", rules: app.model.guarantees });
    const bare = find(withoutProtocol, "canvas.select-all-works-on-a-selection");
    expect(bare.status).toBe("violated");
    expect(bare.message).toBe("not enabled when doc.selection = {1 element}, doc.shapes = {}");

    expect(find(findings, "canvas.select-all-works-on-a-selection").status).toBe("proved");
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

  it("catches a selection that names a shape which no longer exists", () => {
    const { app, doc } = makeDiagramApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    doc.add("rect");
    doc.select(["s1"]);
    doc.shapes.delete("s1");

    const findings = check(app.model, rules, { snapshot: app.snapshot() });
    expect(find(findings, "Selection.items-exist@canvas").status).toBe("violated");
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

  it("marks the rows of a shut menu absent, and a refusing tool's button disabled", () => {
    const { app } = makeDiagramApp();
    const snapshot = app.snapshot();

    expect(snapshot.nodes.get("canvas.menu.edit/cmd:diagram.copy")?.present).toBe(false);
    expect(snapshot.nodes.get("canvas/cmd:diagram.delete")).toEqual({
      present: true,
      enabled: false,
      refusal: "Nothing is selected.",
    });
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

    const text = [
      schemaText(app.model),
      rulesText(rules),
      snapshotText(app.model, app.snapshot()),
    ].join("\n\n");
    await expect(text + "\n").toMatchFileSnapshot("./views/diagram.uxmodel.txt");
  });

  it("reports counts a reader can scan", () => {
    const { app } = makeDiagramApp();
    const findings = check(app.model, rulesFor(app.model, "desktop", houseRules));
    expect({
      proved    : count(findings, "proved"),
      violated  : count(findings, "violated"),
      unverified: count(findings, "unverified"),
    }).toEqual({ proved: 27, violated: 3, unverified: 5 });
  });
});
