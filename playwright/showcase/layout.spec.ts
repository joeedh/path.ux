import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { memoryPickers, openSection, run } from "./app";

type SareaLike = {
  area?: { tagName: string };
  editors: { tagName: string; _id: string }[];
  switcher?: {
    select(id: string, event: PointerEvent): void;
    tbar: { tbar: { tabs: { active?: { name: string } } } };
  };
  switchEditor(cls: unknown): void;
};
type ScreenLike = {
  sareas: SareaLike[];
  splitArea(sarea: SareaLike, t?: number, horiz?: boolean): SareaLike;
};

/** The tag of each area's editor, menu bar left out, in screen order. */
function editors(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const screen = (window as unknown as { C: { screen: ScreenLike } }).C.screen;
    return screen.sareas
      .map((s) => s.area?.tagName.toLowerCase() ?? "")
      .filter((tag) => tag.startsWith("showcase-"))
      .sort();
  });
}

/**
 * Switches the area showing `from` to the editor whose tag is `to`, through the tab strip's own
 * handler, so the strip's saved state follows, as it does for a click on a tab.
 */
function switchArea(page: Page, from: string, to: string) {
  return page.evaluate(
    ([a, b]) => {
      const screen = (window as unknown as { C: { screen: ScreenLike } }).C.screen;
      const sarea = screen.sareas.find((s) => s.area?.tagName.toLowerCase() === a)!;
      const target = sarea.editors.find((e) => e.tagName.toLowerCase() === b)!;
      sarea.switcher!.select(target._id, undefined as unknown as PointerEvent);
    },
    [from, to]
  );
}

/** Waits until some area's tab strip shows `name` as the active tab, which is what Save writes. */
function stripShows(page: Page, name: string) {
  return page.waitForFunction((n) => {
    const screen = (window as unknown as { C: { screen: ScreenLike } }).C.screen;
    return screen.sareas.some((s) => s.switcher?.tbar.tbar.tabs.active?.name === n);
  }, name);
}

test.describe("the showcase screen layout", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 800 });
    await page.addInitScript(memoryPickers);
    await openShowcase(page);
    await openSection(page, "showcase-forms-x");
  });

  test("a split area, switched to another section, survives Save and Open", async ({ page }) => {
    // split the one area, which arrives holding a copy of Forms, and show the tool log in it
    await page.evaluate(() => {
      const screen = (window as unknown as { C: { screen: ScreenLike } }).C.screen;
      const forms = screen.sareas.find(
        (s) => s.area?.tagName.toLowerCase() === "showcase-forms-x"
      )!;
      const added = screen.splitArea(forms, 0.5, false);
      added.switchEditor(customElements.get("showcase-toollog-x"));
    });
    await stripShows(page, "Tool Log");
    await expect.poll(() => editors(page)).toEqual(["showcase-forms-x", "showcase-toollog-x"]);

    await run(page, "app.save()");

    // rearrange: the tool log area becomes About, so the saved arrangement is not the current one
    await switchArea(page, "showcase-toollog-x", "showcase-about-x");
    await expect.poll(() => editors(page)).toEqual(["showcase-about-x", "showcase-forms-x"]);

    await run(page, "app.open()");
    await expect.poll(() => editors(page)).toEqual(["showcase-forms-x", "showcase-toollog-x"]);
  });
});
