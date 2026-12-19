import { describe, expect, test, vi } from "vitest";
import { PackFlags, UIBase } from "../../scripts/core/ui_base";
import type { PopupContainer } from "../../scripts/screen/FrameManager_popup";
import type { NumSlider } from "../../scripts/widgets/ui_numsliders";
import { ToolTip } from "../../scripts/widgets/ui_widgets2";
import { SliderPanel, currentPanel } from "../../scripts/widgets/numslider/panel";
import type { SliderTrigger } from "../../scripts/widgets/numslider/trigger";
import { container, env, pointer, rect, settle, setupSliderTests } from "./harness";

// The trigger a touch slider draws as: press then release, keys, and where the setting reaches

setupSliderTests();

SliderPanel.makePopup = () => {
  const p = UIBase.createElement("screen-popup-x") as unknown as PopupContainer;
  p.ctx = { screen: { _popup_safe: false, _popups: [] } } as never;
  p.onRemove = () => {};
  document.body.appendChild(p);
  p.checkInit();
  return p;
};

function build(packflag = PackFlags.NO_NUMSLIDER_TEXTBOX) {
  const con = container();
  con.sliderPopup = true;
  const slider = con.slider("x" as never, { packflag }) as NumSlider<never>;
  slider.update();
  const trigger = slider.touch.trigger as SliderTrigger;
  const box = trigger.shadow.querySelector("[role=slider]") as HTMLElement;
  rect(box, 0, 0, 300, 44);
  box.setPointerCapture = () => {};
  return { con, slider, trigger, box };
}

const BARE = { packflag: PackFlags.NO_NUMSLIDER_TEXTBOX };

const press = (box: HTMLElement, x = 10, type = "pointerdown") =>
  box.dispatchEvent(pointer(type, x, 10));

describe("the trigger", () => {
  test("a slider under sliderPopup draws as a trigger with its name and value", () => {
    const { trigger, slider } = build();
    expect(trigger).toBeDefined();
    expect(slider.touch.mode).toBe("trigger");
    expect(trigger.shadow.textContent).toContain("Radius");
    expect(trigger.shadow.textContent).toContain("5");
  });

  test("a press does nothing until the release over it opens the panel", () => {
    const { box } = build();
    press(box);
    expect(currentPanel()).toBeUndefined();
    press(box, 10, "pointerup");
    expect(currentPanel()).toBeDefined();
    currentPanel()!.close();
  });

  test("a release off the trigger, a cancel or a lost capture opens nothing", () => {
    const { box } = build();
    press(box);
    press(box, 400, "pointerup");
    press(box);
    press(box, 10, "pointercancel");
    press(box, 10, "pointerup");
    press(box);
    press(box, 10, "lostpointercapture");
    press(box, 10, "pointerup");
    expect(currentPanel()).toBeUndefined();
  });

  test("a disabled trigger's release explains itself and opens nothing", () => {
    const show = vi.spyOn(ToolTip, "show").mockReturnValue({ end() {} } as never);
    const { box, slider } = build();
    env.model.screen = {} as never;
    slider.disabled = true;
    press(box);
    press(box, 10, "pointerup");
    expect(currentPanel()).toBeUndefined();
    expect(show).toHaveBeenCalledOnce();
    expect(String(show.mock.calls[0][0])).toContain("Unavailable");
    show.mockRestore();
  });

  test("Enter opens, the arrows step without opening", async () => {
    const { box } = build();
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    await settle();
    expect(env.model.x).toBeGreaterThan(5);
    expect(currentPanel()).toBeUndefined();
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(currentPanel()).toBeDefined();
    currentPanel()!.close();
  });

  test("the slider's own pointer handlers stand aside", () => {
    const { slider, box } = build();
    press(box);
    expect(slider.mdown).toBeFalsy();
  });
});

describe("the compact look", () => {
  // a slider with its text box, whose widget is the one prop() gives an app
  const boxed = () => {
    const con = container();
    con.sliderPopup = true;
    const outer = con.slider("x" as never) as unknown as HTMLElement & {
      numslider: NumSlider<never>;
      update(): void;
    };
    outer.update();
    outer.numslider.update();
    return outer;
  };
  const parts = (slider: NumSlider<never>) => {
    const trigger = slider.touch.trigger as SliderTrigger;
    const [name, value] = trigger.shadow.querySelectorAll<HTMLElement>("[role=slider] > span");
    return { name, value, glyph: trigger.shadow.querySelector("svg")! };
  };

  test("a slider that does not ask keeps its value box's width and its mark", () => {
    const { value, glyph } = parts(boxed().numslider);
    expect(value.style.minWidth).toBe("64px");
    expect(glyph.style.display).toBe("");
  });

  test("asking on the widget prop() returned narrows the box and drops the mark", () => {
    const slider = boxed();
    slider.setAttribute("trigger-look", "compact");
    slider.update();
    slider.numslider.update();
    const { name, value, glyph } = parts(slider.numslider);
    expect(name.textContent).toBe("Radius");
    expect(value.style.minWidth).toBe("");
    expect(value.style.padding).toBe("4px 6px");
    expect(glyph.style.display).toBe("none");

    slider.removeAttribute("trigger-look");
    slider.numslider.update();
    expect(value.style.minWidth).toBe("64px");
  });
});

describe("where the setting reaches", () => {
  test("off by default on the desktop", () => {
    const con = container();
    const slider = con.slider("x" as never, BARE) as NumSlider<never>;
    slider.update();
    expect(slider.touch.mode).toBe("inline");
  });

  test("false on a slider keeps it inline under a container that turns them on", () => {
    const con = container();
    con.sliderPopup = true;
    const slider = con.slider("x" as never, BARE) as NumSlider<never>;
    slider.sliderPopup = false;
    slider.update();
    expect(slider.touch.mode).toBe("inline");
  });

  test("turning it off again puts the canvas back", () => {
    const { con, slider } = build();
    con.sliderPopup = false;
    slider.update();
    expect(slider.touch.mode).toBe("inline");
    expect(slider.touch.trigger).toBeUndefined();
  });

  test("a slider with a text box packs the slider alone", () => {
    const con = container();
    con.sliderPopup = true;
    const outer = con.slider("x" as never) as unknown as {
      _textbox: HTMLElement;
      update(): void;
      numslider: NumSlider<never>;
    };
    outer.update();
    expect(outer._textbox.isConnected).toBe(false);
    outer.numslider.update();
    expect(outer.numslider.touch.mode).toBe("trigger");
  });

  test("Q4: the label folds into the trigger", () => {
    const con = container();
    con.sliderPopup = true;
    con.slider("x" as never, { packflag: PackFlags.FORCE_PROP_LABELS });
    expect(con.querySelector("widget-with-label-x")).toBeNull();
  });
});
