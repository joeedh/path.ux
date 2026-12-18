import { describe, expect, test } from "vitest";
import { PackFlags } from "../../scripts/core/ui_base";
import type { NumSliderSimpleBase } from "../../scripts/widgets/ui_numsliders";
import { container, env, settle, setupSliderTests } from "./harness";

// Q8 of the slider popup design: NO_NUMSLIDER_TEXTBOX takes a simple slider's text box away

setupSliderTests();

const SIMPLE = PackFlags.SIMPLE_NUMSLIDERS;
const BARE = PackFlags.NO_NUMSLIDER_TEXTBOX;

describe("the four slider cases", () => {
  test.each([
    ["roller with a text box", 0, "numslider-textbox-x"],
    ["roller without", BARE, "numslider-x"],
    ["simple with a text box", SIMPLE, "numslider-simple-x"],
    ["simple without", SIMPLE | BARE, "numslider-simple-base-x"],
  ])("%s", (_name, packflag, tag) => {
    const con = container();
    const slider = con.slider("y" as never, { packflag });
    expect(slider.tagName.toLowerCase()).toBe(tag);
  });

  test("a bare simple slider writes its path, one undo step per write", async () => {
    const con = container();
    const slider = con.slider("y" as never, {
      packflag: SIMPLE | BARE,
    }) as NumSliderSimpleBase<never>;
    slider.beginUndoStep();
    slider.setValue(0.25);
    await settle();
    expect(env.model.y).toBe(0.25);
    expect(env.model.toolstack.length).toBe(1);
    slider.beginUndoStep();
    slider.setValue(0.75);
    await settle();
    expect(env.model.toolstack.length).toBe(2);
  });
});
