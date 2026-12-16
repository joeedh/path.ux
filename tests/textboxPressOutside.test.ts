import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import type { Container } from "../scripts/core/ui";
import type { SliderWithTextbox } from "../scripts/widgets/ui_numsliders";
import type { TextBox } from "../scripts/widgets/ui_textbox";
// registers every widget the container builds
import "../scripts/pathux";

// J65: a primary press outside a focused bound text box ends its edit. The box blurs, and its
// blur handler commits a valid value and resets an invalid one

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  num = 0.5;
  state = {};
  api!: DataAPI;
  toolstack!: ToolStack;
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

let ctx: Ctx;
let con: Container;
let field: SliderWithTextbox;
let outside: HTMLElement;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function press(target: Element, button = 0) {
  target.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, button, isPrimary: true })
  );
}

async function typeIn(text: string, box: TextBox = field._textbox) {
  box.dom.focus();
  box.dom.value = text;
  box.dom.dispatchEvent(new Event("input"));
  await settle();
}

beforeAll(() => {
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

beforeEach(async () => {
  document.body.innerHTML = "";
  ctx = new Ctx();
  const api = new DataAPI();
  const st = api.mapStruct(Ctx);
  st.float("num", "num", "Number").range(0, 1);
  api.rootContextStruct = st;
  buildToolSysAPI(api as DataAPI, false);
  ctx.api = api;
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;

  con = UIBase.createElement("colframe-x") as unknown as Container;
  document.body.appendChild(con);
  con.ctx = ctx as never;
  con.setUndo(true);
  field = con.slider("num" as never, { packflag: 0 }) as unknown as SliderWithTextbox;
  field.checkInit();
  // written once at the end of the edit, as paint's typed fields are
  field.realtime = false;
  field.flushUpdate();
  flushPathNotifications();
  outside = document.createElement("div");
  document.body.appendChild(outside);
  await settle();
});

describe("a press outside a focused text box", () => {
  test("commits a valid value and takes the focus from the box", async () => {
    expect(field._textbox).toBeDefined();
    await typeIn("0.25");
    expect(ctx.num).toBe(0.5);
    press(outside);
    await settle();
    expect(ctx.num).toBe(0.25);
    expect(field._textbox.shadow.activeElement).toBeNull();
    expect(ctx.toolstack.length).toBe(1);
  });

  test("resets an invalid value and writes nothing", async () => {
    await typeIn("x");
    press(outside);
    await settle();
    expect(ctx.num).toBe(0.5);
    // the box shows the model value again, with its unit
    expect(parseFloat(field._textbox.text)).toBe(0.5);
    expect(ctx.toolstack.length).toBe(0);
  });

  test("leaves the edit open for a press on the field that owns the box", async () => {
    await typeIn("0.25");
    press(field);
    press(field._textbox);
    await settle();
    expect(ctx.num).toBe(0.5);
    expect(field._textbox.shadow.activeElement).toBe(field._textbox.dom);
  });

  test("leaves the edit open for a press of another button", async () => {
    await typeIn("0.25");
    press(outside, 2);
    await settle();
    expect(ctx.num).toBe(0.5);
    expect(field._textbox.shadow.activeElement).toBe(field._textbox.dom);
  });
});

describe("a press outside a plain bound text box", () => {
  test("lets the focus go from an invalid number, which then shows the model's value", async () => {
    const box = con.textbox("num" as never) as unknown as TextBox;
    box.realtime = false;
    box.flushUpdate();
    flushPathNotifications();
    await settle();

    await typeIn("x", box);
    press(outside);
    await settle();
    expect(box.shadow.activeElement).toBeNull();
    expect(ctx.num).toBe(0.5);
    expect(ctx.toolstack.length).toBe(0);

    // the error flash runs for about 355ms
    await new Promise((resolve) => setTimeout(resolve, 600));
    await settle();
    expect(parseFloat(box.text)).toBe(0.5);
  });
});
