import { describe, expect, test } from "vitest";
import { PackFlags, UIBase } from "../../scripts/core/ui_base";
import type { PopupContainer } from "../../scripts/screen/FrameManager_popup";
import type { NumSlider } from "../../scripts/widgets/ui_numsliders";
import { SliderRulerHandler } from "../../scripts/widgets/ui_numsliders";
import { SliderPanel, currentPanel, type PanelAnchor } from "../../scripts/widgets/numslider/panel";
import { SliderTarget } from "../../scripts/widgets/numslider/touch_mode";
import { container, env, pointer, settle, setupSliderTests } from "./harness";

// The floating panel's session: one undo step, Revert, the close paths and typing

setupSliderTests();

SliderPanel.makePopup = () => {
  const p = UIBase.createElement("screen-popup-x") as unknown as PopupContainer;
  p.ctx = { screen: { _popup_safe: false, _popups: [] } } as never;
  p.onRemove = () => {};
  document.body.appendChild(p);
  p.checkInit();
  return p;
};

function anchor(): PanelAnchor & { open: boolean[] } {
  const open: boolean[] = [];
  return {
    open,
    ctx                  : env.model as never,
    getBoundingClientRect: () => new DOMRect(0, 100, 300, 44),
    setOpen              : (o) => open.push(o),
    focusTrigger         : () => {},
  };
}

function open(packflag = PackFlags.NO_NUMSLIDER_TEXTBOX) {
  const con = container();
  const slider = con.slider("x" as never, { packflag }) as NumSlider<never>;
  const target = new SliderTarget({ slider: slider as never, style: "roller", hasTextBox: true });
  const a = anchor();
  const panel = SliderPanel.open([target], 0, a);
  const field = panel.shadow.querySelector("input") as HTMLInputElement;
  return { slider, target, panel, anchor: a, field, con };
}

const steps = () => env.model.toolstack.length;

async function type(field: HTMLInputElement, text: string, key = "Enter") {
  field.dispatchEvent(new FocusEvent("focus"));
  field.value = text;
  field.dispatchEvent(new Event("input"));
  field.dispatchEvent(new KeyboardEvent("keydown", { key }));
  await settle();
}

describe("a panel session", () => {
  test("steps and a typed value make one undo step, and closing ends the run", async () => {
    const { panel, field, slider } = open();
    panel.stepBy(1);
    await settle();
    panel.stepBy(1);
    await settle();
    await type(field, "40");
    expect(env.model.x).toBe(40);
    expect(steps()).toBe(1);
    panel.close();
    expect(panel.isClosed).toBe(true);
    // a write after the session is a step of its own
    slider.setValue(50);
    await settle();
    expect(steps()).toBe(2);
  });

  test("the session never folds into the action before it", async () => {
    const con = container();
    const slider = con.slider("x" as never, {
      packflag: PackFlags.NO_NUMSLIDER_TEXTBOX,
    }) as NumSlider<never>;
    slider.setValue(20);
    await settle();
    const target = new SliderTarget({ slider: slider as never, style: "roller" });
    const panel = SliderPanel.open([target], 0, anchor());
    panel.stepBy(1);
    await settle();
    expect(steps()).toBe(2);
    panel.close();
  });

  test("Revert writes the opening value back and closes", async () => {
    const { panel } = open();
    panel.stepBy(1);
    panel.stepBy(1);
    await settle();
    expect(env.model.x).toBe(7);
    panel.revert();
    await settle();
    expect(env.model.x).toBe(5);
    expect(panel.isClosed).toBe(true);
  });

  test("closing during a drag keeps the drag's writes and ends it", async () => {
    const { panel, target } = open();
    target.slider.setAttribute("linear", "");
    const drag = new SliderRulerHandler(panel as never, pointer("pointerdown", 0));
    (panel as unknown as { drag: unknown }).drag = drag;
    drag.on_pointermove(pointer("pointermove", 100));
    drag.on_pointermove(pointer("pointermove", 100));
    await settle();
    panel.close();
    await settle();
    expect(env.model.x).toBeCloseTo(15);
    expect(steps()).toBe(1);
  });

  test("an undo closes the panel before it runs, taking the session back whole", async () => {
    const { panel } = open();
    panel.stepBy(1);
    panel.stepBy(1);
    await settle();
    await env.model.toolstack.undo();
    expect(panel.isClosed).toBe(true);
    expect(env.model.x).toBe(5);
  });

  test("one panel at a time", () => {
    const first = open().panel;
    const second = open().panel;
    expect(first.isClosed).toBe(true);
    expect(currentPanel()).toBe(second);
    second.close();
  });

  test("a removed slider closes its panel", () => {
    const { panel, con } = open();
    con.remove();
    expect(panel.isClosed).toBe(true);
  });

  test("a path that stops resolving closes the panel", () => {
    const { panel, slider } = open();
    slider.updateFromPath(undefined, { resolved: false, path: "x" } as never);
    expect(panel.isClosed).toBe(true);
  });
});

describe("typing in the panel", () => {
  test("a value that does not parse writes nothing and keeps the edit", async () => {
    const { panel, field } = open();
    await type(field, "abc");
    expect(env.model.x).toBe(5);
    expect(panel.editing).toBe(true);
    panel.close();
  });

  test("a value past the range is clamped", async () => {
    const { panel, field } = open();
    await type(field, "500");
    expect(env.model.x).toBe(100);
    panel.close();
  });

  test("Escape puts the text back and writes nothing, and the blur after does not commit", async () => {
    const { panel, field } = open();
    await type(field, "40", "Escape");
    field.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(env.model.x).toBe(5);
    expect(panel.editing).toBe(false);
    panel.close();
  });

  test("while typing, Escape is left to the field, not the popup", () => {
    const { panel, field } = open();
    field.dispatchEvent(new FocusEvent("focus"));
    expect(panel.popup?.escapeCloses?.()).toBe(false);
    panel.close();
  });

  test("a cancelled slidertypedcommit drops the value", async () => {
    const { panel, field, slider } = open();
    const heard: string[] = [];
    slider.addEventListener("slidertypedbegin", () => heard.push("begin"));
    slider.addEventListener("slidertypedcommit", (e) => {
      heard.push("commit");
      e.preventDefault();
    });
    await type(field, "40");
    expect(env.model.x).toBe(5);
    expect(heard).toEqual(["begin", "begin", "commit"]);
    panel.close();
  });
});
