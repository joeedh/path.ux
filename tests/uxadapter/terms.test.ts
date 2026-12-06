import { describe, expect, test } from "vitest";

import { DataAPI, DataStruct } from "../../scripts/path-controller/controller/controller";
import { kind, typeText } from "../../scripts/uxmodel/types";
import { readTerms, typeNameOf, writtenPath } from "../../scripts/uxadapter/terms";

class Layer {
  id = 0;
  name = "";
  visible = true;
  color = [0, 0, 0, 1];
}

class Doc {
  layers: Layer[] = [];
  activeLayer = -1;
  width = 100;
}

class Tools {
  mode = 0;
  snap = 0;
  zoom = 1;
}

function makeApi() {
  const api = new DataAPI();
  const root = new DataStruct();
  api.setRoot(root);

  const layer = api.mapStruct(Layer);
  layer.int("id", "id", "Id");
  layer.string("name", "name", "Name");
  layer.bool("visible", "visible", "Visible");
  layer.color4("color", "color", "Color");

  const doc = api.mapStruct(Doc);
  doc.int("activeLayer", "activeLayer", "Active Layer");
  doc.int("width", "width", "Width").readOnly();
  doc.list<Doc, number, Layer | undefined>("layers", "layers", {
    get      : (_api: DataAPI, list: Doc, key: number) => list.layers.find((l) => l.id === key),
    getKey   : (_api: DataAPI, _list: Doc, item: Layer | undefined) => item?.id,
    getIter  : (_api: DataAPI, list: Doc) => list.layers,
    getLength: (_api: DataAPI, list: Doc) => list.layers.length,
    getStruct: () => layer,
  });

  const tools = api.mapStruct(Tools);
  tools.enum("mode", "mode", { PAINT: 0, SHAPE: 1 }, "Mode");
  tools.flags("snap", "snap", { GRID: 1, POINTS: 2 }, "Snap");
  tools.float("zoom", "zoom", "Zoom");

  root.struct("doc", "doc", "Document", doc);
  root.struct("tools", "tools", "Tools", tools);
  return api;
}

describe("the terms of a data API", () => {
  test("each property is a term of the state type it holds", () => {
    const terms = new Map(readTerms(makeApi()).map((t) => [t.path, t]));
    const typeOf = (path: string) => {
      const type = terms.get(path)?.type;
      return type === undefined ? undefined : typeText(type);
    };

    expect(typeOf("doc.width")).toBe("number");
    expect(typeOf("doc.activeLayer")).toBe("number");
    expect(typeOf("tools.zoom")).toBe("number");
    expect(typeOf("tools.mode")).toBe("ToolsMode");
    expect(typeOf("tools.snap")).toBe("set<ToolsSnap>");
    expect(terms.get("tools.mode")?.enumValues).toEqual({ PAINT: 0, SHAPE: 1 });
    expect(terms.get("tools.mode")?.keyed).toBe(false);
  });

  test("a list is typed only when its members' kind is given", () => {
    const untyped = readTerms(makeApi()).find((t) => t.path === "doc.layers");
    expect(untyped?.type).toBeUndefined();
    expect(untyped?.why).toBe("a list whose members have no declared kind");

    const layerKind = kind("Layer");
    const typed = readTerms(makeApi(), { listKinds: new Map([["doc.layers", layerKind]]) }).find(
      (t) => t.path === "doc.layers"
    );
    expect(typed?.type === undefined ? undefined : typeText(typed.type)).toBe(
      "ordered set<ref Layer>"
    );
  });

  test("a member's fields are keyed, and a color holds no state type", () => {
    const terms = new Map(readTerms(makeApi()).map((t) => [t.path, t]));
    expect(terms.get("doc.layers[n].name")?.keyed).toBe(true);
    expect(terms.get("doc.layers[n].visible")?.type).toBeDefined();
    expect(terms.get("doc.layers[n].color")?.type).toBeUndefined();
    expect(terms.get("doc.layers[n].color")).toMatchObject({
      prop: "Vec4Property",
      why : "a Vec4Property, which no state type holds",
    });
  });

  test("a read-only property is marked, and a list names its members' structs", () => {
    const api = makeApi();
    const terms = new Map(readTerms(api).map((t) => [t.path, t]));
    expect(terms.get("doc.width")?.readOnly).toBe(true);
    expect(terms.get("doc.activeLayer")?.readOnly).toBeUndefined();
    const layerStruct = api.structs.find((s) => s.members.some((m) => m.apiname === "visible"));
    expect(terms.get("doc.layers")?.memberStructs).toEqual([layerStruct?.name]);
  });

  test("an excluded path leaves out everything under it", () => {
    const paths = readTerms(makeApi(), { exclude: ["tools"] }).map((t) => t.path);
    expect(paths.some((path) => path.startsWith("tools"))).toBe(false);
    expect(paths).toContain("doc.width");
  });

  test("an enum type is named after its path", () => {
    expect(typeNameOf("tools.mode")).toBe("ToolsMode");
    expect(typeNameOf("tools.shape_tool")).toBe("ToolsShapeTool");
    expect(typeNameOf("tools.brushes[n].type")).toBe("ToolsBrushesType");
  });

  test("a widget's datapath names the term it writes", () => {
    expect(writtenPath("tools.mode[PAINT]")).toEqual({ path: "tools.mode", keyed: false });
    expect(writtenPath("doc.layers[3].opacity")).toEqual({
      path : "doc.layers[n].opacity",
      keyed: true,
    });
    expect(writtenPath("doc.width")).toEqual({ path: "doc.width", keyed: false });
  });
});
