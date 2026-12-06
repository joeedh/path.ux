import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { schemaText, snapshotText } from "../../scripts/uxmodel/emit";
import { nodeIdParts, nodeIdProblem, parseNodeId, printNodeId } from "../../scripts/uxmodel/ids";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
} from "../../scripts/uxmodel/json";
import { machine, row } from "../../scripts/uxmodel/machine";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { commandKey, nodeId, type Rule } from "../../scripts/uxmodel/model";
import { eq, state, type Term } from "../../scripts/uxmodel/predicate";
import { bool, num, str } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, statusOf } from "./probe";

const S = {
  layers: state("doc.layers", num),
  order : state("doc.order", num),
  name  : state("doc.name", str),
  tag   : state("doc.tag", str),
  armed : state("canvas.armed", bool),
};

// toolpaths with their arguments, as the paint app names its commands
const ids = {
  up    : "layer.move(dir=1)",
  down  : "layer.move(dir=-1)",
  add   : "layer.add(type='RASTER')",
  rename: "layer.rename(name='a: b c')",
  tag   : "layer.tag(label='x#1 50%')",
  commit: 'layer.commit(mode = "fast")',
  place : "layer.place(kind='raster', at=1)",
};

function make() {
  const doc = { layers: 1, order: 0, name: "", tag: "", armed: false };
  const Up = tool({
    id    : ids.up,
    name  : "Raise",
    writes: [S.order],
    run: (d: typeof doc) => {
      d.order++;
    },
  });
  const Down = tool({
    id    : ids.down,
    name  : "Lower",
    writes: [S.order],
    run: (d: typeof doc) => {
      d.order--;
    },
  });
  const Add = tool({
    id    : ids.add,
    name  : "Add Raster",
    writes: [S.layers],
    run: (d: typeof doc) => {
      d.layers++;
    },
  });
  const Rename = tool({
    id    : ids.rename,
    name  : "Rename",
    canRun: (d: typeof doc) => (d.layers > 0 ? true : { reason: "No layer." }),
    reads : [S.layers],
    writes: [S.name],
    run: (d: typeof doc) => {
      d.name = "a: b c";
    },
  });
  const Tag = tool({
    id    : ids.tag,
    name  : "Tag",
    writes: [S.tag],
    run: (d: typeof doc) => {
      d.tag = "x#1 50%";
    },
  });
  const Place = tool({ id: ids.place, name: "Place", writes: [], run: () => {} });
  const Commit = tool({
    id      : ids.commit,
    name    : "Commit",
    requires: eq(S.armed, true),
    writes  : [S.armed],
    run: (d: typeof doc) => {
      d.armed = false;
    },
  });
  const Placing = machine(
    "canvas.place",
    "idle",
    [
      row("idle", `command:${ids.place}`, "placing", { does: "arm" }),
      row("placing", "press", "idle", { command: ids.commit }),
      row("placing", "key:Escape", "idle", { does: "disarm", restores: true }),
    ],
    undefined,
    { arm: [S.armed], disarm: [S.armed] }
  );
  let surface = "";
  const app = appOf(
    doc,
    new Probe<typeof doc>(
      "canvas",
      [
        keymap("canvas", [
          ["ctrl+ArrowUp", Up],
          ["ctrl+ArrowDown", Down],
          ["shift+A", Add],
          ["Enter", Commit],
        ]),
      ],
      (ux) => {
        ux.state(S.layers, () => doc.layers)
          .state(S.order, () => doc.order)
          .state(S.name, () => doc.name)
          .state(S.tag, () => doc.tag)
          .state(S.armed, () => doc.armed);
        ux.toolbar().tool(Up).tool(Down).tool(Add).tool(Rename).tool(Tag).tool(Place);
        ux.menu("layer", "Layer").tool(Add).tool(Up, { as: "menu: up" });
        surface = ux.surface("view", {
          facts   : () => new Map<Term, unknown>(),
          machines: [
            [
              Placing,
              {
                arm: () => {
                  doc.armed = true;
                },
                disarm: () => {
                  doc.armed = false;
                },
              },
            ],
          ],
        });
      }
    )
  );
  return { app, doc, surface };
}

const rules: Rule[] = [
  { kind: "unique-keys", id: "unique", why: "Ids name one node." },
  { kind: "no-dead-bindings", id: "dead", why: "Keys are usable." },
  { kind: "machines-sound", id: "sound", why: "Gestures finish." },
  { kind: "valid-state", id: "valid", why: "Values fit." },
  {
    kind    : "route",
    id      : "visible",
    why     : "Commands are found by looking.",
    commands: { all: true, except: [ids.commit] },
    anyOf   : ["menu", "button"],
  },
  {
    kind    : "route",
    id      : "commit-by-gesture",
    why     : "A placement is committed by a press.",
    commands: { ids: [ids.commit] },
    anyOf   : ["gesture"],
  },
  {
    kind   : "enabled",
    id     : "commit-when-armed",
    why    : "A press commits while placing.",
    command: ids.commit,
    when   : eq(S.armed, true),
    expect : true,
  },
  {
    kind   : "enabled",
    id     : "rename-with-a-layer",
    why    : "A layer can be renamed.",
    command: ids.rename,
    when   : eq(S.armed, false),
    expect : true,
  },
];

const statuses = (findings: readonly Finding[], ...ruleIds: string[]) =>
  Object.fromEntries(ruleIds.map((rule) => [rule, statusOf(findings, rule)]));

describe("command ids that carry arguments", () => {
  it("keep their arguments in node ids, which split into three fields and print back", () => {
    const { app } = make();
    const add = nodeId({ scope: "canvas", key: commandKey(ids.add) });
    expect(app.model.nodes.has(add)).toBe(true);
    expect(parseNodeId(add)).toEqual({ scope: "canvas", kind: "cmd", subject: ids.add });
    expect(parseNodeId("canvas/cmd:" + ids.rename)?.subject).toBe(ids.rename);
    for (const [id, node] of app.model.nodes) {
      const parts = nodeIdParts(node);
      expect(nodeIdProblem(parts)).toBeUndefined();
      expect(printNodeId(parts)).toBe(id);
    }
    expect(parseNodeId("canvas.menu.layer/cmd:menu: up")?.subject).toBe("menu: up");
    expect(parseNodeId("canvas")).toBeUndefined();
    // a key with no kind is all subject, and so is one with a slash before its colon
    expect(parseNodeId("a/b/c:d")).toEqual({ scope: "a", subject: "b/c:d" });
    expect(parseNodeId("a/save")).toEqual({ scope: "a", subject: "save" });
    expect(nodeIdProblem({ scope: "a", kind: "c:d", subject: "x" })).toBeDefined();
    expect(nodeIdProblem({ scope: "a", subject: "c:d" })).toBeDefined();
  });

  it("pass the static checks", () => {
    const { app } = make();
    const findings = check(app.model, rulesFor(app.model, "probe", rules));
    expect(listed(findings, "violated")).toEqual([]);
    expect(statuses(findings, "unique", "dead", "sound", "commit-by-gesture")).toEqual({
      unique             : ["proved"],
      dead               : ["proved"],
      // the handler arm writes canvas.armed, which the requirement of the commit reads
      sound              : ["unverified"],
      "commit-by-gesture": ["proved"],
    });
    expect(statusOf(findings, "visible")).toEqual(Array(6).fill("proved"));
    expect(schemaText(app.model)).toContain(
      `idle --command:${ids.place}--> placing: arm\n  placing --press--> idle: run ${ids.commit}`
    );
  });

  it("pass a snapshot check, also after the JSON form", () => {
    const { app } = make();
    const snapshot = app.snapshot();
    const findings = check(app.model, rulesFor(app.model, "probe", rules), { snapshot });
    expect(listed(findings, "violated")).toEqual([]);
    expect(statusOf(findings, "rename-with-a-layer")).toEqual(["observed"]);
    expect(schemaToJSON(app.model).nodes.map((node) => node.id)).toContainEqual({
      scope  : "canvas",
      kind   : "cmd",
      subject: ids.add,
    });
    expect(snapshotToJSON(snapshot).nodes.map((node) => node.id.subject)).toContain(ids.rename);

    const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      // the rules above name these terms, so the model read has to hold the same objects
      terms    : Object.values(S),
    });
    const { model } = read;
    const back = snapshotFromJSON(JSON.parse(JSON.stringify(snapshotToJSON(snapshot))), read);
    expect(schemaText(model)).toBe(schemaText(app.model));
    expect(snapshotText(model, back)).toBe(snapshotText(app.model, snapshot));
    expect(check(model, rulesFor(model, "probe", rules), { snapshot: back })).toEqual(findings);
  });

  it("pass a trace check", () => {
    const { app, doc, surface } = make();
    const click = (command: string) =>
      app.click(nodeId({ scope: "canvas", key: commandKey(command) }));
    app.pressKey("ctrl+ArrowUp");
    click(ids.add);
    click(ids.place);
    app.pointer(surface, "press");
    click(ids.tag);
    click(ids.rename);
    app.pressKey("shift+A");
    click(ids.place);
    app.pressKey("Escape");
    expect(doc).toEqual({ layers: 3, order: 1, name: "a: b c", tag: "x#1 50%", armed: false });
    expect(app.trace.map((event) => event.step?.on ?? event.command)).toEqual([
      ids.up,
      ids.add,
      `command:${ids.place}`,
      "press",
      ids.tag,
      ids.rename,
      ids.add,
      `command:${ids.place}`,
      "key:Escape",
    ]);

    const findings = check(app.model, rulesFor(app.model, "probe", rules), { trace: app.trace });
    expect(listed(findings, "violated")).toEqual([]);
    expect(
      statuses(findings, "conformance.keys", "conformance.machines", "conformance.writes")
    ).toEqual({
      "conformance.keys"    : ["observed"],
      "conformance.machines": ["observed"],
      "conformance.writes"  : ["observed"],
    });
  });
});
