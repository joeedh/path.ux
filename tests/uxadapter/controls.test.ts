import { beforeAll, describe, expect, test } from "vitest";

import { UIBase } from "../../scripts/core/ui_base";
import type { Container } from "../../scripts/core/ui";
import "../../scripts/core/ui_containers";
import "../../scripts/widgets/ui_widgets";
import { DataAPI } from "../../scripts/path-controller/controller/controller";
import { ToolOp } from "../../scripts/path-controller/toolsys/toolop";
import { IntProperty } from "../../scripts/path-controller/toolsys/toolprop";
import { ToolRegistry } from "../../scripts/path-controller/toolsys/toolregistry";
import { KeyMap } from "../../scripts/path-controller/util/simple_events";
import type { IContextBase } from "../../scripts/core/context_base";
import {
  boundRead,
  countChrome,
  readControls,
  toolButtonRead,
  tooltipHotkey,
} from "../../scripts/uxadapter/controls";
import { controlKey } from "../../scripts/uxadapter/merge";

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;

  // happy-dom has no 2d canvas, and labels and tab bars draw on one
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
});

class MoveTool extends ToolOp<{ dir: IntProperty }> {
  static tooldef() {
    return {
      uiname     : "Move",
      toolpath   : "controls_test.move",
      description: "Move the thing",
      inputs     : { dir: new IntProperty(1) },
    };
  }
}

function makeCtx(): IContextBase {
  const registry = new ToolRegistry(undefined, "controls_test_registry");
  registry.register(MoveTool as never);
  const api = new DataAPI();
  api.registries = [...api.registries, registry];
  return { api, screen: { sareas: [], keymap: new KeyMap() } } as unknown as IContextBase;
}

function container(ctx: IContextBase): Container {
  const con = UIBase.createElement("rowframe-x") as Container;
  con.ctx = ctx as never;
  con.checkInit();
  return con;
}

function bound(con: Container, tag: string, datapath: string): UIBase {
  const widget = UIBase.createElement(tag) as UIBase;
  widget.setAttribute("datapath", datapath);
  con.add(widget as never);
  return widget;
}

describe("a tool button's meta record", () => {
  test("gives the command with its arguments, the label and the tooltip", () => {
    const con = container(makeCtx());
    const up = toolButtonRead(con.tool("controls_test.move(dir=1)|Up")!)!;
    const down = toolButtonRead(con.tool("controls_test.move(dir=-1)")!)!;

    expect(up.kind).toBe("tool-button");
    expect(up.command).toBe("controls_test.move(dir=1)");
    expect(up.label).toBe("Up");
    expect(up.tooltip).toBe("Move the thing");
    expect(down.command).toBe("controls_test.move(dir=-1)");
    expect(controlKey(up)).not.toBe(controlKey(down));
  });

  test("an element with no record is not a tool button", () => {
    expect(toolButtonRead(document.createElement("div"))).toBeUndefined();
  });

  test("the hotkey text is the line after the description", () => {
    expect(tooltipHotkey("Take back the last change\n\tHotkey: Ctrl+Z")).toBe("Ctrl+Z");
    expect(tooltipHotkey("Move\n\tCtrl-M")).toBe("Ctrl-M");
    expect(tooltipHotkey("Move")).toBeUndefined();
    expect(tooltipHotkey(undefined)).toBeUndefined();
  });
});

describe("a bound widget", () => {
  test("gives its datapath, and its key drops a member's id", () => {
    const con = container(makeCtx());
    const read = boundRead(bound(con, "textbox-x", "doc.layers[7].name"))!;

    expect(read.kind).toBe("bound");
    expect(read.datapath).toBe("doc.layers[7].name");
    expect(controlKey(read)).toBe("prop:doc.layers[n].name");
  });

  test("an enum item keeps its item in the key", () => {
    const con = container(makeCtx());
    const read = boundRead(bound(con, "textbox-x", "tools.mode[PAINT]"))!;
    expect(controlKey(read)).toBe("prop:tools.mode[PAINT]");
  });

  test("a plain element with a datapath attribute is not a widget", () => {
    const div = document.createElement("div");
    div.setAttribute("datapath", "a.b");
    expect(boundRead(div)).toBeUndefined();
  });
});

describe("the controls under a container", () => {
  test("are tool buttons and bound widgets, and a widget's parts are not controls", () => {
    const con = container(makeCtx());
    con.tool("controls_test.move(dir=1)");
    const outer = bound(con, "textbox-x", "tools.size");
    const part = UIBase.createElement("textbox-x") as UIBase;
    part.setAttribute("datapath", "tools.size");
    outer.shadow.appendChild(part);
    bound(con, "textbox-x", "tools.name");

    const reads = readControls(con);
    expect(reads.map((read) => read.command ?? read.datapath)).toEqual([
      "controls_test.move(dir=1)",
      "tools.size",
      "tools.name",
    ]);
  });

  test("a tab that is not open is read, and marked as not drawn", () => {
    const con = container(makeCtx());
    const tabs = con.tabs("top");
    tabs.tab("First").tool("controls_test.move(dir=1)");
    tabs.tab("Second").tool("controls_test.move(dir=-1)");

    const reads = readControls(con);
    const second = reads.find((read) => read.command === "controls_test.move(dir=-1)");
    expect(reads.map((read) => read.command).sort()).toEqual([
      "controls_test.move(dir=-1)",
      "controls_test.move(dir=1)",
    ]);
    expect(second?.shown).toBe(false);
    expect(second?.inClosedPage).toBe(true);
    expect(second?.hiddenInPage).toBeUndefined();
  });

  test("a screen border that only sheets own is not counted", () => {
    const root = document.createElement("div");
    const borders = [0, 1].map(() => root.appendChild(document.createElement("screenborder-x")));
    document.body.appendChild(root);
    expect(countChrome(root).border).toBe(2);
    borders[0].style.visibility = "hidden";
    expect(countChrome(root).border).toBe(1);
    root.remove();
  });

  test("a control the app hid on a tab that is not open is marked as hidden there", () => {
    const con = container(makeCtx());
    const tabs = con.tabs("top");
    tabs.tab("First");
    const panel = tabs.tab("Second").row();
    panel.tool("controls_test.move(dir=1)");
    panel.style.display = "none";

    const [read] = readControls(con);
    expect(read.command).toBe("controls_test.move(dir=1)");
    expect(read.shown).toBe(false);
    expect(read.inClosedPage).toBe(true);
    expect(read.hiddenInPage).toBe(true);
  });
});
