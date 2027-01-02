import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection, type ShowcaseWindow } from "./app";

// The menu of a right-clicked border. Its rows start tools that wait for a press to say which tile.
// It ignores its first press, so a mouse starts them on the release. An app's own menu starts them
// on the press, which "the mouse after a row press" stands for

type Tile = { pos: number[]; size: number[]; area?: { tagName: string } };
type MenuLike = { ignoreFirstClick: number };
type ToolScreen = Record<"splitTool" | "hintPickerTool" | "areaDragTool", () => void>;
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

  for (const shake of [0, 2]) {
    test(`a double click opens it, the mouse moving ${shake}px in each press`, async ({ page }) => {
      const before = await tiles(page);
      const [x, y] = [before[1].x, before[1].y + before[1].h / 2];
      for (const clickCount of [1, 2]) {
        await page.mouse.move(x, y);
        await page.mouse.down({ clickCount });
        await page.mouse.move(x + shake, y);
        await page.mouse.up({ clickCount });
      }
      await expect(page.locator("menu-x li", { hasText: "Split Area" })).toBeVisible();
      expect(await tiles(page)).toEqual(before);

      await page.locator("menu-x li", { hasText: "Collapse Area" }).click();
      await page.mouse.click(before[0].x + 100, before[0].y + 500);
      await expect.poll(async () => (await tiles(page)).length).toBe(1);
    });
  }

  test("a double tap opens it, and its rows take a tap", async ({ page }) => {
    const before = await tiles(page);
    const at = [before[1].x, before[1].y + before[1].h / 2] as const;
    await page.touchscreen.tap(...at);
    await expect(page.locator("menu-x li")).toHaveCount(0);
    await page.touchscreen.tap(...at);
    const row = page.locator("menu-x li", { hasText: "Split Area" });
    await expect(row).toBeVisible();

    // it stays open once the rest of the second tap has arrived
    await page.waitForTimeout(600);
    await expect(row).toBeVisible();
    expect(await tiles(page)).toEqual(before);

    await row.tap();
    await page.touchscreen.tap(before[0].x + 100, before[0].y + 500);
    await expect.poll(async () => (await tiles(page)).length).toBe(3);
  });

  test("a drag of the border moves it and opens no menu", async ({ page }) => {
    const [left, right] = await tiles(page);
    await page.mouse.move(right.x, right.y + right.h / 2);
    await page.mouse.down();
    await page.mouse.move(right.x + 60, right.y + right.h / 2, { steps: 6 });
    await page.mouse.up();
    expect((await tiles(page))[0].w).toBeCloseTo(left.w + 60, -1);
    await expect(page.locator("menu-x li")).toHaveCount(0);
  });

  for (const tool of ["hintPickerTool", "areaDragTool"] as const) {
    test(`a row that starts ${tool} on its press leaves it running`, async ({ page }) => {
      const [left, right] = await tiles(page);
      await page.mouse.click(right.x, right.y + right.h / 2, { button: "right" });
      const item = page.locator("menu-x li", { hasText: "Split Area" });
      await item.evaluate((li, name) => {
        ((li.getRootNode() as ShadowRoot).host as unknown as MenuLike).ignoreFirstClick = 0;
        const screen = (window as unknown as ShowcaseWindow).C.screen as unknown as ToolScreen;
        screen.splitTool = () => screen[name]();
      }, tool);
      await item.click();
      const running = () =>
        page.evaluate(() => (window as unknown as { _haveModal(): boolean })._haveModal());
      expect(await running()).toBe(true);

      if (tool === "areaDragTool") {
        // the box at the centre of a tile puts the dragged tile in its place
        await page.mouse.move(left.x + left.w / 2, left.y + left.h / 2, { steps: 5 });
        await page.mouse.down();
        await page.mouse.up();
        await expect.poll(async () => (await tiles(page)).length).toBe(1);
      } else {
        await page.keyboard.press("Escape");
      }
      expect(await running()).toBe(false);
    });
  }

  test("a tap on a drop box drops, and a tap beside them ends the area drag", async ({ page }) => {
    const [left, right] = await tiles(page);
    const start = () =>
      page.evaluate(() => {
        const screen = (window as unknown as ShowcaseWindow).C.screen as unknown as ToolScreen;
        screen.areaDragTool();
        return (window as unknown as { _haveModal(): boolean })._haveModal();
      });
    const running = () =>
      page.evaluate(() => (window as unknown as { _haveModal(): boolean })._haveModal());

    expect(await start()).toBe(true);
    await page.touchscreen.tap(left.x + 30, left.y + left.h - 30);
    expect(await running()).toBe(false);
    expect(await tiles(page)).toHaveLength(2);

    await page.mouse.move(right.x + right.w / 2, right.y + right.h / 2);
    expect(await start()).toBe(true);
    await page.touchscreen.tap(left.x + left.w / 2, left.y + left.h / 2);
    await expect.poll(async () => (await tiles(page)).length).toBe(1);
    expect(await running()).toBe(false);
  });
});
