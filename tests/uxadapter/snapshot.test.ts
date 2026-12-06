import { beforeAll, describe, expect, test } from "vitest";

import { getIconManager } from "../../scripts/core/base/ui_icons";
import { UIBase } from "../../scripts/core/ui_base";
import type { Container } from "../../scripts/core/ui";
import "../../scripts/core/ui_containers";
import "../../scripts/widgets/ui_widgets";
import "../../scripts/widgets/ui_numsliders";
import { DataAPI, DataStruct } from "../../scripts/path-controller/controller/controller";
import { ToolOp } from "../../scripts/path-controller/toolsys/toolop";
import { ToolRegistry } from "../../scripts/path-controller/toolsys/toolregistry";
import { KeyMap } from "../../scripts/path-controller/util/simple_events";
import { buildModel } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { type AdapterContext } from "../../scripts/uxadapter/read_app";
import { readSnapshot, type SnapshotRead } from "../../scripts/uxadapter/snapshot";
import { measuredSizes } from "../../scripts/uxadapter/sizes";
import { schemaToJSON } from "../../scripts/uxmodel/json";
import { type FamilyDecl } from "../../scripts/uxadapter/types";
import { appRead, goodDeclarations } from "./fixture";

// readSnapshot on a live page built to match the adapter's fixture model: a Layers editor with
// an Undo button and layer rows, and a Properties editor with the doc and brush controls

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
  // happy-dom loads no icon sheet, and a panel's header draws an icon
  for (const sheet of getIconManager().iconsheets as unknown as { image: unknown }[]) {
    sheet.image ??= { src: "" };
  }
});

/** What the test's tools answer, set per test. */
const answers: { undo: unknown; setActive: unknown } = { undo: true, setActive: true };

class UndoTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Undo", toolpath: "app.undo", inputs: {} };
  }
  static canRun() {
    return answers.undo as true;
  }
}

class SetActiveTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Set Active", toolpath: "layer.set_active", inputs: {} };
  }
  static canRun() {
    if (answers.setActive instanceof Error) {
      throw answers.setActive;
    }
    return answers.setActive as true;
  }
}

class Layer {
  constructor(public id: number) {}
}

class Doc {
  width = 100;
  height = 80;
  activeLayer = 2;
  layers = [new Layer(1), new Layer(2)];
}

class Brush {
  constructor(
    public id: number,
    public radius = 12
  ) {}
}

class Tools {
  mode = 1;
  activeBrush = 1;
  brushes = [new Brush(1), new Brush(2)];
  get brush() {
    return this.brushes.find((b) => b.id === this.activeBrush);
  }
}

function makeApi() {
  const registry = new ToolRegistry(undefined, "snapshot_test_registry");
  registry.register(UndoTool as never);
  registry.register(SetActiveTool as never);
  const api = new DataAPI();
  api.registries = [registry];
  const root = new DataStruct();
  api.setRoot(root);

  const layer = api.mapStruct(Layer);
  layer.int("id", "id", "Id");
  const doc = api.mapStruct(Doc);
  doc.int("width", "width", "Width");
  doc.int("height", "height", "Height");
  doc.int("activeLayer", "activeLayer", "Active Layer");
  // a list's callbacks get the list itself
  doc.list<Layer[], number, Layer | undefined>("layers", "layers", {
    get      : (_api: DataAPI, list: Layer[], key: number) => list.find((l) => l.id === key),
    getKey   : (_api: DataAPI, _list: Layer[], item: Layer | undefined) => item?.id,
    getIter  : (_api: DataAPI, list: Layer[]) => list,
    getLength: (_api: DataAPI, list: Layer[]) => list.length,
    getStruct: () => layer,
  });

  const brush = api.mapStruct(Brush);
  brush.float("radius", "radius", "Radius");
  const tools = api.mapStruct(Tools);
  tools.enum("mode", "mode", { PAINT: 0, SHAPE: 1 }, "Mode");
  tools.int("activeBrush", "activeBrush", "Active Brush");
  tools.struct("brush", "brush", "Brush", brush);
  tools.list<Brush[], number, Brush | undefined>("brushes", "brushes", {
    get      : (_api: DataAPI, list: Brush[], key: number) => list.find((b) => b.id === key),
    getKey   : (_api: DataAPI, _list: Brush[], item: Brush | undefined) => item?.id,
    getIter  : (_api: DataAPI, list: Brush[]) => list,
    getLength: (_api: DataAPI, list: Brush[]) => list.length,
    getStruct: () => brush,
  });

  root.struct("doc", "doc", "Document", doc);
  root.struct("tools", "tools", "Tools", tools);
  return api;
}

class LayersArea extends HTMLElement {
  _area_id = 1;
  static define() {
    return { areaname: "layers" };
  }
  getKeyMaps() {
    return [];
  }
}

class PropertiesArea extends HTMLElement {
  _area_id = 2;
  static define() {
    return { areaname: "properties" };
  }
  getKeyMaps() {
    return [];
  }
}

customElements.define("snapshot-test-layers", LayersArea);
customElements.define("snapshot-test-properties", PropertiesArea);

type Live = {
  ctx: AdapterContext & { doc: Doc; tools: Tools };
  layers: LayersArea;
  properties: PropertiesArea;
  layersCon: Container;
  propsCon: Container;
};

/** A live page for the fixture: both editors drawn, each with a container holding controls. */
function live(): Live {
  document.body.innerHTML = "";
  const layers = document.createElement("snapshot-test-layers") as LayersArea;
  const properties = document.createElement("snapshot-test-properties") as PropertiesArea;
  const sareas = Object.assign([{ area: layers }, { area: properties }], {
    active: { area: properties },
  });
  const ctx = {
    api   : makeApi(),
    screen: { sareas, keymap: new KeyMap(), testAllKeyMaps: false },
    doc   : new Doc(),
    tools : new Tools(),
  } as unknown as Live["ctx"];
  const con = (area: HTMLElement) => {
    const c = UIBase.createElement("rowframe-x") as Container;
    c.ctx = ctx as never;
    area.appendChild(c);
    c.checkInit();
    return c;
  };
  document.body.append(layers, properties);
  return { ctx, layers, properties, layersCon: con(layers), propsCon: con(properties) };
}

function bound(con: Container, tag: string, datapath: string): UIBase {
  const widget = UIBase.createElement(tag) as UIBase;
  widget.setAttribute("datapath", datapath);
  con.add(widget as never);
  return widget;
}

function hide(el: Element) {
  Object.defineProperty(el, "checkVisibility", { value: () => false, configurable: true });
}

function rect(el: Element, x: number, y: number, width: number, height: number) {
  el.getBoundingClientRect = () =>
    ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }) as DOMRect;
}

const fixtureModel = () => buildModel(appRead(), goodDeclarations(), new DeclarationCheck()).model;

const FAMILY: FamilyDecl = { ...goodDeclarations().families![0], memberAttribute: "data-layer-id" };

function take(l: Live): Promise<SnapshotRead> {
  return readSnapshot(l.ctx, { model: fixtureModel(), families: [FAMILY] });
}

const node = (read: SnapshotRead, scope: string, subject: string) =>
  read.snapshot.nodes.find((n) => n.id.scope === scope && n.id.subject === subject);

/** The fixture's controls, all drawn: Undo in Layers, the four in Properties. */
function fullPage(l: Live) {
  const undo = l.layersCon.tool("app.undo()")!;
  const width = bound(l.propsCon, "textbox-x", "doc.width");
  const height = bound(l.propsCon, "textbox-x", "doc.height");
  const radius = bound(l.propsCon, "textbox-x", "tools.brush.radius");
  const brushes = bound(l.propsCon, "listbox-x", "tools.brushes");
  return { undo, width, height, radius, brushes };
}

describe("a snapshot records", () => {
  test("each term's value as the model's type holds it", async () => {
    const l = live();
    fullPage(l);
    const values = Object.fromEntries((await take(l)).snapshot.values);
    expect(values["doc.width"]).toBe(100);
    expect(values["tools.mode"]).toBe("SHAPE");
    expect(values["doc.layers"]).toEqual({ list: [1, 2] });
    expect(values["tools.brush.radius"]).toBe(12);
  });

  test("each command's answer, a refusal with its text", async () => {
    const l = live();
    fullPage(l);
    answers.undo = { reason: "Nothing to undo" };
    answers.setActive = true;
    const read = await take(l);
    answers.undo = true;
    expect(read.snapshot.commands).toEqual([
      { id: "app.undo()", enabled: false, refusal: "Nothing to undo" },
      { id: "layer.set_active", enabled: true },
    ]);
  });

  test("a command that answers with a promise as pending, with no answer", async () => {
    const l = live();
    fullPage(l);
    answers.setActive = Promise.resolve({ reason: "busy" });
    const read = await take(l);
    answers.setActive = true;
    expect(read.snapshot.commands).toEqual([
      { id: "app.undo()", enabled: true },
      { id: "layer.set_active", enabled: false, pending: true },
    ]);
    // no menu is open, so no row shows what it waits on
    expect(read.pendingRows).toEqual({});
  });

  test("a drawn control present, enabled as drawn, and a disabled one disabled", async () => {
    const l = live();
    const { width, height } = fullPage(l);
    height.disabled = true;
    const read = await take(l);
    expect(width.disabled).toBe(false);
    expect(node(read, "properties", "doc.width")).toMatchObject({ present: true, enabled: true });
    expect(node(read, "properties", "doc.height")).toMatchObject({ present: true, enabled: false });
    expect(node(read, "layers", "app.undo()")).toMatchObject({ present: true, enabled: true });
  });

  test("a control built and hidden as absent, and one not built at all as absent", async () => {
    const l = live();
    const { radius, brushes } = fullPage(l);
    hide(radius);
    brushes.remove();
    const read = await take(l);
    expect(node(read, "properties", "tools.brush.radius")).toMatchObject({ present: false });
    expect(node(read, "properties", "tools.brushes")).toMatchObject({ present: false });
  });

  test("a widget made of bound parts as its parts are drawn", async () => {
    const l = live();
    const { radius } = fullPage(l);
    const parts = ["numslider-x", "textbox-x"].map((tag) => {
      const part = UIBase.createElement(tag) as UIBase;
      part.ctx = l.ctx as never;
      part.setAttribute("datapath", "tools.brush.radius");
      radius.shadow.appendChild(part);
      part.disabled = true;
      return part;
    });
    expect(radius.disabled).toBe(false);
    const read = await take(l);
    expect(node(read, "properties", "tools.brush.radius")).toMatchObject({
      present: true,
      enabled: false,
    });

    parts[0].disabled = false;
    const mixed = await take(l);
    expect(parts.map((p) => p.disabled)).toEqual([false, true]);
    expect(node(mixed, "properties", "tools.brush.radius")).toBeUndefined();
    expect(mixed.leftOut).toContain(
      "node properties/prop:tools.brush.radius: its parts are drawn enabled and disabled at once"
    );
  });

  test("a family member for each element its selector matches", async () => {
    const l = live();
    fullPage(l);
    for (const id of [1, 2]) {
      const row = document.createElement("div");
      row.setAttribute("data-layer-id", String(id));
      l.layersCon.shadow.appendChild(row);
    }
    const read = await take(l);
    expect(
      read.snapshot.nodes.filter((n) => n.id.kind === "item").map((n) => n.id.subject)
    ).toEqual(["Layer/1", "Layer/2"]);
  });

  test("the open scopes and the active one", async () => {
    const l = live();
    fullPage(l);
    const read = await take(l);
    expect(read.snapshot.openScopes).toEqual(["layers", "properties"]);
    expect(read.snapshot.activeScope).toBe("properties");
  });

  test("the shorter side of a drawn control, a list box's from its rows", async () => {
    const l = live();
    const { width, brushes } = fullPage(l);
    rect(width, 10, 10, 120, 22.5);
    rect(brushes, 10, 40, 120, 96);
    for (const name of ["one", "two"]) {
      const row = (brushes as unknown as { addItem(name: string): HTMLElement }).addItem(name);
      rect(row, 10, 40, 120, 24);
    }
    const read = await take(l);
    expect(read.sizes["properties/prop:doc.width"]).toBe(22.5);
    expect(read.sizes["properties/list:tools.brushes"]).toBe(24);

    const sized = measuredSizes(schemaToJSON(fixtureModel()), [{ state: "a", sizes: read.sizes }]);
    const size = (subject: string) =>
      sized.schema.nodes.find((n) => n.id.subject === subject)?.size;
    expect(size("doc.width")).toBe(22.5);
    expect(size("tools.brushes")).toBe(24);
  });

  test("a drawn control a press at its centre does not reach", async () => {
    const l = live();
    const { width, height } = fullPage(l);
    rect(width, 10, 10, 120, 22);
    rect(height, 10, 2000, 120, 22);
    const from = document.elementFromPoint;
    document.elementFromPoint = (x: number, y: number) => (y < 768 ? width : null);
    try {
      const read = await take(l);
      expect(read.unreached).toEqual(["properties/prop:doc.height"]);
      expect(read.sizes["properties/prop:doc.height"]).toBe(22);
    } finally {
      document.elementFromPoint = from;
    }
  });
});

describe("a snapshot leaves out", () => {
  test("a value whose path does not resolve", async () => {
    const l = live();
    fullPage(l);
    l.ctx.tools.activeBrush = 99;
    const read = await take(l);
    expect(read.snapshot.values.map(([path]) => path)).not.toContain("tools.brush.radius");
    expect(read.leftOut.filter((l) => l.startsWith("value tools.brush.radius"))).toHaveLength(1);
  });

  test("a command whose canRun throws", async () => {
    const l = live();
    fullPage(l);
    answers.setActive = new Error("boom");
    const read = await take(l);
    answers.setActive = true;
    expect(read.snapshot.commands.map((c) => c.id)).toEqual(["app.undo()"]);
    expect(read.leftOut).toContain("command layer.set_active: canRun throws Error: boom");
  });

  test("a control on a tab page that is not open, which is not recorded absent either", async () => {
    const l = live();
    const tabs = l.propsCon.tabs("top");
    bound(tabs.tab("First") as never, "textbox-x", "doc.width");
    bound(tabs.tab("Second") as never, "textbox-x", "doc.height");
    const read = await take(l);
    expect(node(read, "properties", "doc.width")).toMatchObject({ present: true });
    expect(node(read, "properties", "doc.height")).toBeUndefined();
    expect(read.leftOut).toContain(
      "node properties/prop:doc.height: on a tab page that is not open"
    );
  });

  test("a control in a collapsed panel", async () => {
    const l = live();
    const panel = l.propsCon.panel("Panel");
    bound(panel as never, "textbox-x", "doc.width");
    panel.closed = true;
    const read = await take(l);
    expect(node(read, "properties", "doc.width")).toBeUndefined();
    expect(read.leftOut).toContain("node properties/prop:doc.width: in a collapsed panel");
  });

  test("a control two editors of one scope draw differently", async () => {
    const l = live();
    fullPage(l);
    const second = document.createElement("snapshot-test-properties") as PropertiesArea;
    document.body.append(second);
    const con = UIBase.createElement("rowframe-x") as Container;
    con.ctx = l.ctx as never;
    second.appendChild(con);
    con.checkInit();
    bound(con, "textbox-x", "doc.width").disabled = true;
    (l.ctx.screen.sareas as { area: Element }[]).push({ area: second });
    const read = await take(l);
    expect(node(read, "properties", "doc.width")).toBeUndefined();
    expect(read.leftOut).toContain(
      "node properties/prop:doc.width: 2 editors draw it, and not alike"
    );
  });

  test("the scopes of an editor that is not drawn", async () => {
    const l = live();
    fullPage(l);
    hide(l.layers);
    const read = await take(l);
    expect(read.snapshot.openScopes).toEqual(["properties"]);
    expect(read.snapshot.nodes.some((n) => n.id.scope === "layers")).toBe(false);
  });
});
