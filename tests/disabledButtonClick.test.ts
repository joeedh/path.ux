import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import type { Container } from "../scripts/core/ui";
import { keymap } from "../scripts/path-controller/util/events";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { KeyMap } from "../scripts/path-controller/util/simple_events";
import type { IContextBase } from "../scripts/core/context_base";

// A disabled button-x or iconbutton-x drops its click on every route: a click event, click(),
// Enter, Space and a touch release. Disabled means disabled, internalDisabled or a disabled
// parent widget (J51)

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
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

afterEach(() => {
  document.body.innerHTML = "";
});

/** A plain tool with no canRun, so its button never follows one. */
class PlainTool extends ToolOp<{}> {
  static runs = 0;
  static tooldef() {
    return { uiname: "Plain", toolpath: "disabled_click_test.plain", inputs: {} };
  }
  undoPre() {}
  undo() {}
  exec() {
    PlainTool.runs++;
  }
}

function makeCtx(): IContextBase {
  const registry = new ToolRegistry(undefined, "disabled_click_test_registry");
  registry.register(PlainTool as never);
  const api = new DataAPI();
  api.registries = [...api.registries, registry];
  const ctx = {
    api,
    toolstack: new ToolStack(),
    screen   : { sareas: [], keymap: new KeyMap() },
    toLocked() {
      return this;
    },
  };
  ctx.toolstack.ctx = ctx as never;
  return ctx as never;
}

function container(): Container {
  const con = UIBase.createElement("rowframe-x") as Container;
  document.body.appendChild(con);
  con.ctx = makeCtx() as never;
  con.checkInit();
  return con;
}

function key(target: EventTarget, keyCode: number) {
  const e = new KeyboardEvent("keydown");
  Object.defineProperty(e, "keyCode", { value: keyCode });
  target.dispatchEvent(e);
}

type Route = (button: HTMLElement) => void;

const routes: [string, Route][] = [
  ["a click event", (b) => b.dispatchEvent(new MouseEvent("click", { bubbles: true }))],
  ["click()", (b) => b.click()],
  ["Enter", (b) => key(b, keymap["Enter"])],
  ["Space", (b) => key(b, keymap["Space"])],
];

/** Builds a button of `kind` in a fresh container, counting its onclick and click listeners. */
function build(kind: "button" | "iconbutton") {
  const con = container();
  const onclick = vi.fn();
  const listener = vi.fn();
  const button = kind === "button" ? con.button("Go", onclick) : con.iconbutton(-1, "Go", onclick);
  button.addEventListener("click", listener);
  return { con, button, onclick, listener };
}

for (const kind of ["button", "iconbutton"] as const) {
  describe(`a disabled ${kind}-x`, () => {
    const ways: [string, (b: UIBase, con: Container) => void][] = [
      ["disabled", (b) => (b.disabled = true)],
      ["internalDisabled", (b) => (b.internalDisabled = true)],
      ["in a disabled container", (_b, con) => (con.disabled = true)],
    ];
    for (const [way, disable] of ways) {
      for (const [name, route] of routes) {
        test(`${way}, drops ${name}`, () => {
          const { con, button, onclick, listener } = build(kind);
          disable(button, con);
          expect(button.disabled).toBe(true);
          route(button);
          expect(onclick).not.toHaveBeenCalled();
          expect(listener).not.toHaveBeenCalled();
        });
      }
    }

    test("drops a touch release", () => {
      const { button, onclick } = build(kind);
      // the press and release listeners are bound at init
      button.checkInit();
      button.disabled = true;
      if (kind === "button") {
        // with auto-depress on, the release returns before the touch route for its own reasons
        (button as unknown as { _auto_depress: boolean })._auto_depress = false;
        const up = new PointerEvent("pointerup", { pointerType: "touch" });
        button.dispatchEvent(up);
      } else {
        // the icon button's touch release runs from its modal handler, pushed at the press
        const handlers: { on_mouseup?(e: Event): void } = {};
        button.pushModal = ((h: typeof handlers) => Object.assign(handlers, h)) as never;
        button.popModal = (() => {}) as never;
        const down = new MouseEvent("mousedown", { button: 0 });
        button.dispatchEvent(down);
        const touch = new MouseEvent("mouseup");
        Object.defineProperty(touch, "sourceCapabilities", { value: { firesTouchEvents: true } });
        expect(handlers.on_mouseup).toBeDefined();
        handlers.on_mouseup!(touch);
      }
      expect(onclick).not.toHaveBeenCalled();
    });

    test("click() runs no press handler", () => {
      const { button } = build(kind);
      const onpress = vi.fn();
      button._onpress = onpress;
      button.disabled = true;
      button.click();
      expect(onpress).not.toHaveBeenCalled();
    });

    test("sends no click to a clickable ancestor", () => {
      const { con, button } = build(kind);
      const ancestor = vi.fn();
      con.addEventListener("click", ancestor);
      button.disabled = true;
      // composed, as a real click is, so it would leave the container's shadow root
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      button.click();
      expect(ancestor).not.toHaveBeenCalled();
      button.disabled = false;
      button.click();
      expect(ancestor).toHaveBeenCalledTimes(1);
    });

    test("runs its onclick once per click when enabled again", () => {
      const { button, onclick, listener } = build(kind);
      button.disabled = true;
      button.click();
      button.disabled = false;
      button.click();
      expect(onclick).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });
}

test("a disabled iconcheck-x does not toggle from Enter, Space or click()", () => {
  const con = container();
  const check = con.iconcheck(undefined, -1, "Check");
  check.checkInit();
  check.disabled = true;
  for (const [, route] of routes) {
    route(check);
  }
  expect(!!check.checked).toBe(false);
  check.disabled = false;
  check.click();
  expect(check.checked).toBe(true);
});

test("a tool button that follows no canRun and that the consumer disabled runs nothing", async () => {
  const con = container();
  const button = con.tool("disabled_click_test.plain()")!;
  PlainTool.runs = 0;
  button.disabled = true;
  button.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(PlainTool.runs).toBe(0);

  button.disabled = false;
  button.click();
  await vi.waitFor(() => expect(PlainTool.runs).toBe(1));
});

test("a button-x disabled under the pointer loses its hover look", () => {
  const { button } = build("button");
  button.checkInit();
  const b = button as unknown as { _highlight: boolean; _pressed: boolean };
  button.dispatchEvent(new PointerEvent("pointerover"));
  expect(b._highlight).toBe(true);
  button.disabled = true;
  expect(b._highlight).toBe(false);
  expect(b._pressed).toBe(false);
  button.disabled = false;
  expect(b._highlight).toBe(false);
});
