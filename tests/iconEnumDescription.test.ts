import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { iconmanager, PackFlags, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import type { Container } from "../scripts/core/ui";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { EnumProperty, FlagProperty } from "../scripts/path-controller/toolsys/toolprop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";

// The buttons checkenum and checkenumPanel build show an item's description where the app gave
// one, and its UI name where the app gave none (J54)

class Model {
  mode = 0;
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

let model: Model;

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
  _setModalAreaClass({ lock() {}, unlock() {} });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

beforeEach(() => {
  model = new Model();
  const api = new DataAPI<never>();
  const def = api.mapStruct(Model);
  def
    .enum("mode", "mode", { PAINT: 0, SHAPE: 1, ERASE: 2 }, "Mode")
    .icons({ PAINT: 1, SHAPE: 2, ERASE: 3 })
    // SHAPE gets a UI name and no description; ERASE gets neither
    .uiNames({ PAINT: "Paint", SHAPE: "Shapes" })
    .descriptions({ PAINT: "Paint with brushes (B)" });
  api.rootContextStruct = def;
  buildToolSysAPI(api as unknown as DataAPI, false);
  model.api = api;
  model.toolstack = new ToolStack(model as never);
  model.toolstack.ctx = model as never;
});

afterEach(() => {
  document.body.innerHTML = "";
});

function container(): Container {
  const con = UIBase.createElement("rowframe-x") as Container;
  document.body.appendChild(con);
  con.ctx = model as never;
  con.checkInit();
  return con;
}

/** Every widget under `root` with a datapath, through shadow roots. */
function bound(root: ParentNode): UIBase[] {
  return Array.from(root.querySelectorAll("*")).flatMap((el) => [
    ...(el.hasAttribute("datapath") ? [el as UIBase] : []),
    ...(el.shadowRoot ? bound(el.shadowRoot) : []),
  ]);
}

const expected = ["Paint with brushes (B)", "Shapes", "Erase"];

describe("an enum's buttons take the description the app gave", () => {
  test("an icon strip built by prop() with USE_ICONS", () => {
    const strip = container().prop("mode", PackFlags.USE_ICONS);
    expect(bound(strip.shadow).map((b) => b.description)).toEqual(expected);
  });

  test("checkenum without icons", () => {
    const strip = container().checkenum("mode");
    expect(bound(strip.shadow).map((b) => b.description)).toEqual(expected);
  });

  for (const packflag of [0, PackFlags.USE_ICONS]) {
    test(`checkenum_panel with packflag ${packflag}`, () => {
      const panel = container().checkenum_panel("mode", "Mode", packflag)!;
      expect(bound(panel.shadow).map((b) => b.description)).toEqual(expected);
    });
  }
});

describe("EnumProperty tells a given description from a filled one", () => {
  test("a filled description is not given; one added is", () => {
    const prop = new EnumProperty(0, { enum: { A: 0, B: 1 } });
    expect(prop.enum.descriptions.A).toBe("A");
    expect(prop.enum.hasDescription("A")).toBe(false);
    prop.addDescriptions({ A: "The first" });
    expect(prop.enum.hasDescription("A")).toBe(true);
    expect(prop.enum.hasDescription("B")).toBe(false);
  });

  test("a description equal to the filled name still counts as given", () => {
    const prop = new EnumProperty(0, { enum: { A: 0, B: 1 } });
    prop.addDescriptions({ A: "A" });
    expect(prop.enum.hasDescription("A")).toBe(true);
  });

  test("updateDefinition keeps the marks of the keys it keeps", () => {
    const prop = new EnumProperty(0, { enum: { A: 0, B: 1 } });
    prop.addDescriptions({ A: "The first", B: "The second" });
    prop.updateDefinition({ A: 0, C: 2 });
    expect(prop.enum.hasDescription("A")).toBe(true);
    expect(prop.enum.hasDescription("B")).toBe(false);
    expect(prop.enum.hasDescription("C")).toBe(false);

    const other = new EnumProperty(0, { enum: { X: 0, Y: 1 } });
    other.addDescriptions({ Y: "Why" });
    prop.updateDefinition(other);
    expect(prop.enum.hasDescription("X")).toBe(false);
    expect(prop.enum.hasDescription("Y")).toBe(true);
  });

  test("a copy keeps the marks, and so does a flag property", () => {
    const prop = new EnumProperty(0, { enum: { A: 0, B: 1 } });
    prop.addDescriptions({ B: "The second" });
    const copy = prop.copy();
    expect(copy.enum.hasDescription("B")).toBe(true);
    expect(copy.enum.hasDescription("A")).toBe(false);

    const flags = new FlagProperty(0, { enum: { ONE: 1, TWO: 2 } });
    flags.addDescriptions({ TWO: "Two of them" });
    expect(flags.enum.hasDescription("TWO")).toBe(true);
    expect(flags.enum.hasDescription("ONE")).toBe(false);
  });
});
