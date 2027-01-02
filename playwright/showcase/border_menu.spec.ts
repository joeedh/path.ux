import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection, type ShowcaseWindow } from "./app";

// The menu of a right-clicked border. Its rows start tools that wait for a press to say which tile.
// It ignores its first press, so a mouse starts them on the release. An app's own menu starts them
// on the press, which "the mouse after a row press" stands for

type Tile = { pos: number[]; size: number[]; area?: { tagName: string } };
type MenuLike = { ignoreFirstClick: number };
type Tiles = { sareas: Tile[]; splitArea(tile: Tile, t: number, horiz: boolean): Tile };

/** The boxes of the tiles that show a section, left to right. */
function tiles(page: Page) {
  return page.evaluate(() => {
    const screen = (window as unknown as ShowcaseWindow).C.screen as unknown as Tiles;
    return screen.sareas
      .filter((s) => s.area?.tagName.toLowerCase().startsWith("showcase-"))
      .map(({ pos, size }) => ({ x: pos[0], y: pos[1], w: size[0], h: size[1] }))
      .sort((a, b) => a.x - b.x || a.y - b.y);
  });
}

test.describe("the border menu", () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 800 });
    await openShowcase(page);
    await openSection(page, "showcase-forms-x");
    await page.evaluate(() => {
      const screen = (window as unknown as ShowcaseWindow).C.screen as unknown as Tiles;
      const forms = screen.sareas.find(
        (s) => s.area?.tagName.toLowerCase() === "showcase-forms-x"
      )!;
      screen.splitArea(forms, 0.5, false);
    });
    await expect.poll(async () => (await tiles(page)).length).toBe(2);
  });

  for (const [row, count] of [
    ["Split Area", 3],
    ["Collapse Area", 1],
  ] as const) {
    for (const input of ["the mouse", "a touch", "the mouse after a row press"] as const) {
      test(`${row} acts on the tile picked with ${input}`, async ({ page }) => {
        const [left, right] = await tiles(page);
        await page.mouse.click(right.x, right.y + right.h / 2, { button: "right" });
        const item = page.locator("menu-x li", { hasText: row });
        await expect(item).toBeVisible();

        const at = [left.x + left.w * 0.5, left.y + left.h * 0.7] as const;
        if (input !== "a touch") {
          if (input !== "the mouse") {
            await item.evaluate((li) => {
              const menu = (li.getRootNode() as ShadowRoot).host as unknown as MenuLike;
              menu.ignoreFirstClick = 0;
            });
          }
          await item.click();
          await page.mouse.move(...at);
          expect(await tiles(page)).toHaveLength(2);
          await page.mouse.click(...at);
        } else {
          await item.tap();
          expect(await tiles(page)).toHaveLength(2);
          await page.touchscreen.tap(...at);
        }

        await expect.poll(async () => (await tiles(page)).length).toBe(count);
        if (row === "Split Area") {
          expect((await tiles(page)).filter((t) => t.x < right.x - 1)).toHaveLength(2);
        }
      });
    }
  }
});
