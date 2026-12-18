import { describe, expect, test } from "vitest";
import cconst from "../../scripts/config/const";
import { PackFlags, UIBase } from "../../scripts/core/ui_base";
import type { PopupContainer } from "../../scripts/screen/FrameManager_popup";
import type { NumSlider } from "../../scripts/widgets/ui_numsliders";
import { env, settle, setupSliderTests } from "./harness";

// Q11: a slider already in a popup draws the panel's controls in place, each action a step

setupSliderTests();

function inPopup() {
  cconst.sliderPopups = true;
  const popup = UIBase.createElement("screen-popup-x") as unknown as PopupContainer;
  popup.ctx = env.model as never;
  document.body.appendChild(popup);
  popup.checkInit();
  const slider = popup.slider("x" as never, {
    packflag: PackFlags.NO_NUMSLIDER_TEXTBOX,
  }) as unknown as NumSlider<never>;
  slider.update();
  return slider;
}

describe("a slider in a popup", () => {
  test("draws as a panel body, with no trigger", () => {
    const slider = inPopup();
    expect(slider.touch.mode).toBe("body");
    expect(slider.touch.trigger).toBeUndefined();
    expect(slider.shadow.querySelector("slider-panel-x")).not.toBeNull();
  });

  test("each step is its own undo step", async () => {
    const slider = inPopup();
    const body = slider.touch.body!;
    body.stepBy(1);
    await settle();
    body.stepBy(1);
    await settle();
    expect(env.model.x).toBe(7);
    expect(env.model.toolstack.length).toBe(2);
  });

  test("outside a popup the same setting gives a trigger", () => {
    cconst.sliderPopups = true;
    const con = UIBase.createElement("container-x") as unknown as PopupContainer;
    con.ctx = env.model as never;
    document.body.appendChild(con);
    con.checkInit();
    const slider = con.slider("x" as never, {
      packflag: PackFlags.NO_NUMSLIDER_TEXTBOX,
    }) as unknown as NumSlider<never>;
    slider.update();
    expect(slider.touch.mode).toBe("trigger");
  });
});
