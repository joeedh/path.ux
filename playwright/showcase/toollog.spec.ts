import { expect, test } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection, run } from "./app";

test.describe("the showcase tool log section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await openShowcase(page);
    await openSection(page, "showcase-toollog-x");
  });

  test("a widget edit, an undo and a redo each add a row with their route", async ({ page }) => {
    const log = page.getByTestId("log-list");

    const input = page.getByTestId("log-name").locator("input").first();
    await input.click();
    await input.fill("Logged");
    await input.press("Enter");
    await expect(log.getByText(/widget: doc\.formName\]\s+ran/)).toHaveCount(1);

    await run(page, "app.undo()");
    await expect(log.getByText(/^undo\s/)).toHaveCount(1);

    await run(page, "app.redo()");
    await expect(log.getByText(/^redo\s/)).toHaveCount(1);
  });
});
