import { describe, expect, it } from "vitest";
import { schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../scripts/uxmodel/model";
import { appOf, listed, Probe, run } from "./probe";

function make() {
  const Paint = tool({ id: "paint.fill", name: "Fill", undoable: true, run: () => {} });
  const Paste = tool({
    id          : "shape.paste",
    name        : "Paste",
    undoable    : true,
    asynchronous: true,
    run         : () => {},
  });
  const Zoom = tool({ id: "view.zoom", name: "Zoom", undoable: false, run: () => {} });
  const Plain = tool({ id: "probe.plain", name: "Plain", run: () => {} });
  return appOf(
    null,
    new Probe<null>(
      "canvas",
      [
        keymap("canvas", [
          ["F", Paint],
          ["ctrl+V", Paste],
          ["Z", Zoom],
          ["P", Plain],
        ]),
      ],
      () => {}
    )
  );
}

describe("a command's attributes", () => {
  it("are printed in the schema only where the host states them", () => {
    const text = schemaText(make().model);
    expect(text).toContain('command shape.paste "Paste"\n  undoable\n  finishes later\n');
    expect(text).toContain('command view.zoom "Zoom"\n  not undoable\n');
    expect(text).toContain('command probe.plain "Plain"\n  route hotkey P');
  });

  it("can be read by a rule written as code", () => {
    const app = make();
    const rule: Rule = {
      kind : "custom",
      id   : "async-is-undoable",
      why  : "A command that finishes later must leave a step undo can reverse.",
      text : "require every asynchronous command to be undoable",
      check: (model) =>
        [...model.commands.values()]
          .filter((command) => command.asynchronous === true)
          .map((command) => ({
            ok     : command.undoable === true,
            subject: command.id,
            message: command.undoable === true ? "is undoable" : "is not undoable",
          })),
    };
    expect(listed(run(app, [rule]), "proved")).toEqual(["async-is-undoable: is undoable"]);
  });

  it("are carried by the JSON form", () => {
    const { model } = make();
    const json = JSON.parse(JSON.stringify(schemaToJSON(model)));
    const back = schemaFromJSON(json, { protocols: [], terms: [] }).model;
    expect(back.commands.get("shape.paste")).toMatchObject({ undoable: true, asynchronous: true });
    expect(back.commands.get("view.zoom")?.undoable).toBe(false);
    expect(back.commands.get("probe.plain")?.undoable).toBeUndefined();
    expect(schemaText(back)).toBe(schemaText(model));
  });
});
