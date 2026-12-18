import { afterEach, expect, test } from "vitest";

import { ToolTip } from "../../scripts/widgets/ui_widgets2";
import { startApp } from "./app";

// A tooltip draws its own box, so the popup holding it draws none of its own, even after the
// popup's setCSS runs again; before, that put the theme's border and shadow back around the tip

afterEach(() => {
  document.body.innerHTML = "";
});

for (const touch of [false, true]) {
  test(`a ${touch ? "touch" : "desktop"} tip's popup keeps no fill, border or shadow`, () => {
    const state = startApp(false);
    const screen = state.screen!;
    const tip = ToolTip.show("Paints with the brush", screen, 40, 40, Infinity, touch);
    const popup = tip._popup!;

    popup.setCSS();
    expect(popup.style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(popup.style.borderStyle).toBe("none");
    expect(popup.style.boxShadow).toBe("none");
    tip.end();
  });
}

test("a touch tip keeps its fill after its own setCSS runs again", () => {
  const state = startApp(false);
  const tip = ToolTip.show("Paints with the brush", state.screen!, 40, 40, Infinity, true);
  tip.setCSS();
  const fill = tip.div.style.backgroundColor;
  expect(fill).not.toBe("rgba(0, 0, 0, 0)");

  tip.setCSS();
  expect(tip.div.style.backgroundColor).toBe(fill);
  expect(tip.style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  tip.end();
});
