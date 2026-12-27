import { expect, test } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection } from "./app";

test.describe("the showcase gallery section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await openShowcase(page);
    await openSection(page, "showcase-gallery-x");
    await expect(page.locator("assetthumb-x").first()).toBeVisible();
  });

  test("virtualizes: far fewer cells than items", async ({ page }) => {
    const cells = await page.locator("assetthumb-x").count();
    expect(cells).toBeGreaterThan(0);
    expect(cells).toBeLessThan(240);
  });

  test("a click selects, a double-click confirms", async ({ page }) => {
    const first = page.locator("assetthumb-x").first();
    await first.click();
    await expect(page.getByTestId("gallery-selected")).toHaveText("Selected: Swatch 0");
    await expect(page.getByTestId("gallery-chosen")).toHaveText("Chosen: none");

    await first.dblclick();
    await expect(page.getByTestId("gallery-chosen")).toHaveText("Chosen: Swatch 0");
  });

  test("the search box filters by a tag", async ({ page }) => {
    const search = page.getByTestId("gallery").locator("input").first();
    await search.fill("yellow");
    await search.press("Enter");

    await page.locator("assetthumb-x").first().click();
    await expect(page.getByTestId("gallery-selected")).toHaveText(/Swatch \d+/);
    const text = await page
      .getByTestId("gallery-selected")
      .evaluate((el) => (el as unknown as { text: string }).text);
    const index = Number(/Swatch (\d+)/.exec(text)?.[1]);
    // yellow spans hues 68 to 112, which are swatches 45 to 75
    expect(index).toBeGreaterThanOrEqual(45);
    expect(index).toBeLessThanOrEqual(75);
  });

  test("the popup returns the chosen swatch", async ({ page }) => {
    await page.getByTestId("gallery-pick").click();
    await expect(page.locator('button-x[name="OK"]')).toBeVisible();

    // the popup's grid is the last one on the page
    await page.locator("assetthumb-x").last().click();
    await page.locator('button-x[name="OK"]').click();

    await expect(page.getByTestId("gallery-chosen")).toHaveText(/Chosen: Swatch \d+/);
  });
});
