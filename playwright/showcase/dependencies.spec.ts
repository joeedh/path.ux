import { expect, test, type Locator } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection } from "./app";

/** A custom element has no native disabled state, so the spec reads its own disabled property. */
const disabled = (widget: Locator) =>
  widget.evaluate((el) => (el as unknown as { disabled: boolean }).disabled);

test.describe("the showcase dependencies section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await openShowcase(page);
    await openSection(page, "showcase-dependencies-x");
  });

  test("a checkbox hides, shows and disables other widgets", async ({ page }) => {
    const color = page.getByTestId("dep-color");
    const note = page.getByTestId("dep-note");
    const target = page.getByTestId("dep-target");
    await expect(color).toBeVisible();
    await expect(note).toBeHidden();
    await expect.poll(() => disabled(target)).toBe(false);

    await page.getByTestId("dep-toggle").click();
    await expect(color).toBeHidden();
    await expect(note).toBeVisible();
    await expect.poll(() => disabled(target)).toBe(true);

    await page.getByTestId("dep-toggle").click();
    await expect(color).toBeVisible();
    await expect(note).toBeHidden();
    await expect.poll(() => disabled(target)).toBe(false);
  });
});
