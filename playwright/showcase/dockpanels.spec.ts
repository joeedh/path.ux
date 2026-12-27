import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { memoryPickers, openSection, run, type ShowcaseWindow } from "./app";

type Placement = Record<string, string[]>;

/** Where each panel sits, read from the editor's own layout state: ids by edge, and the floating ones. */
function placement(page: Page): Promise<Placement> {
  return page.evaluate(() => {
    type Layout = {
      regions: { side: number; stacks: { panelIds: string[] }[] }[];
      floating: { panelId: string }[];
    };
    const sides = ["left", "right", "top", "bottom"];
    const sareas = (window as unknown as ShowcaseWindow).C.screen.sareas;
    const editor = sareas.find((s) => s.area?.tagName.toLowerCase() === "showcase-dockpanels-x")!
      .area as unknown as { panels: { saveLayout(): Layout } };
    const layout = editor.panels.saveLayout();

    const out: Record<string, string[]> = { floating: layout.floating.map((f) => f.panelId) };
    for (const region of layout.regions) {
      out[sides[region.side]] = region.stacks.flatMap((s) => s.panelIds);
    }
    return out;
  });
}

test.describe("the showcase dock panels section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 800 });
    await page.addInitScript(memoryPickers);
    await openShowcase(page);
    await openSection(page, "showcase-dockpanels-x");
    await expect(page.getByText("Tools", { exact: true }).first()).toBeVisible();
  });

  test("opens with each panel on its declared edge", async ({ page }) => {
    const where = await placement(page);
    expect(where.left).toEqual(["tools"]);
    expect(where.right).toEqual(["properties", "notes"]);
    expect(where.floating).toEqual([]);
  });

  test("a panel docks to another edge and floats", async ({ page }) => {
    await page.getByTestId("dock-left").click();
    await expect.poll(async () => (await placement(page)).left).toEqual(["tools", "properties"]);

    await page.getByTestId("dock-float").click();
    await expect.poll(async () => (await placement(page)).floating).toEqual(["tools"]);
    expect((await placement(page)).left).toEqual(["properties"]);
  });

  test("the layout survives Save and Open, and Reset brings the defaults back", async ({
    page,
  }) => {
    await page.getByTestId("dock-left").click();
    await page.getByTestId("dock-float").click();
    await expect.poll(async () => (await placement(page)).floating).toEqual(["tools"]);

    await run(page, "app.save()");
    await page.getByTestId("dock-reset").click();
    await expect.poll(async () => (await placement(page)).floating).toEqual([]);

    await run(page, "app.open()");
    await expect.poll(async () => (await placement(page)).floating).toEqual(["tools"]);
    expect((await placement(page)).left).toEqual(["properties"]);
  });
});
