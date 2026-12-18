import { expect, test } from "vitest";
import { UIBase } from "../../scripts/core/ui_base";
import type { NumSliderSimpleBase } from "../../scripts/widgets/ui_numsliders";
import { container, setupSliderTests } from "./harness";

// A bare simple slider disables when its path stops resolving, as a roller does

setupSliderTests();

test("a bare simple slider disables when its path stops resolving", () => {
  const con = container();
  const slider = UIBase.createElement(
    "numslider-simple-base-x"
  ) as unknown as NumSliderSimpleBase<never>;
  slider.setAttribute("datapath", "y");
  con.add(slider as never);
  slider.updateFromPath(undefined, { resolved: false, path: "y" } as never);
  expect(slider.disabled).toBe(true);
  slider.updateFromPath(0.5, { resolved: true, path: "y" } as never);
  expect(slider.disabled).toBe(false);
});
