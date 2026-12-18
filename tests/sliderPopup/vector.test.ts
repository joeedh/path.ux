import { describe, expect, test } from "vitest";
import { UIBase } from "../../scripts/core/ui_base";
import { flushPathNotifications } from "../../scripts/path-controller/controller/pathwatch";
import type { PopupContainer } from "../../scripts/screen/FrameManager_popup";
import type { VectorPanel, VectorPopupButton } from "../../scripts/widgets/ui_widgets2";
import type { NumSlider } from "../../scripts/widgets/ui_numsliders";
import { SliderPanel, currentPanel } from "../../scripts/widgets/numslider/panel";
import { container, env, pointer, rect, settle, setupSliderTests } from "./harness";

// A vector's components on a phone: compact triggers that open one panel with a switcher

setupSliderTests();

SliderPanel.makePopup = () => {
  const p = UIBase.createElement("screen-popup-x") as unknown as PopupContainer;
  p.ctx = { screen: { _popup_safe: false, _popups: [] } } as never;
  p.onRemove = () => {};
  document.body.appendChild(p);
  p.checkInit();
  return p;
};

async function vector() {
  const con = container();
  con.sliderPopup = true;
  const vp = con.prop("v" as never) as unknown as VectorPanel<never>;
  vp.update();
  flushPathNotifications();
  vp.update();
  // the first value schedules a rebuild, which must land before a panel opens
  await settle();
  const inner = (i: number) =>
    (vp.sliders[i] as unknown as { numslider: NumSlider<never> }).numslider;
  for (let i = 0; i < 3; i++) {
    inner(i).update();
  }
  return { vp, inner };
}

describe("a vector on a phone", () => {
  test("its components are compact triggers", async () => {
    const { vp, inner } = await vector();
    expect(vp.compactSliders).toBe(true);
    const trigger = inner(1).touch.trigger!;
    expect(trigger.shadow.textContent).toContain("Y");
    expect(trigger.shadow.textContent).toContain("2");
  });

  test("a component opens one panel for the vector, on that component", async () => {
    const { inner } = await vector();
    inner(1).touch.trigger!.openPanel();
    const panel = currentPanel()!;
    expect(panel.targets.length).toBe(3);
    expect(panel.index).toBe(1);
    panel.close();
  });

  test("a switch keeps Fine and the session, which is one undo step", async () => {
    const { inner } = await vector();
    inner(1).touch.trigger!.openPanel();
    const panel = currentPanel()!;
    panel.stepBy(1);
    await settle();
    panel.fine = true;
    panel.switchTo(0);
    expect(panel.fine).toBe(true);
    panel.stepBy(1);
    await settle();
    panel.close();
    expect([...env.model.v]).toEqual([
      1 + panel.targets[0].shownStep,
      2 + panel.targets[1].shownStep,
      3,
    ]);
    expect(env.model.toolstack.length).toBe(1);
  });
});

describe("a vector popup button on a phone", () => {
  test("a press arms it and the release over it opens the vector's panel", async () => {
    const con = container();
    con.sliderPopup = true;
    const button = UIBase.createElement(
      "vector-popup-button-x"
    ) as unknown as VectorPopupButton<never>;
    button.setAttribute("datapath", "v");
    con.add(button as never);
    button.update();
    flushPathNotifications();
    await settle();
    rect(button, 0, 0, 100, 44);
    button._onpress(button);
    expect(currentPanel()).toBeUndefined();
    window.dispatchEvent(pointer("pointerup", 10, 10));
    await settle();
    const panel = currentPanel()!;
    expect(panel.targets.map((t) => t.label)).toEqual(["X", "Y", "Z"]);
    panel.stepBy(1);
    await settle();
    expect(env.model.v[0]).toBeGreaterThan(1);
    panel.close();
  });

  test("a release off it opens nothing", () => {
    const con = container();
    con.sliderPopup = true;
    const button = UIBase.createElement(
      "vector-popup-button-x"
    ) as unknown as VectorPopupButton<never>;
    button.setAttribute("datapath", "v");
    con.add(button as never);
    rect(button, 0, 0, 100, 44);
    button._onpress(button);
    window.dispatchEvent(pointer("pointerup", 300, 10));
    expect(currentPanel()).toBeUndefined();
  });
});
