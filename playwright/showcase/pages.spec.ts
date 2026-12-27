import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection, type ShowcaseWindow } from "./app";

const docValue = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as ShowcaseWindow).C.doc[k], key);

test.describe("the showcase pages section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openShowcase(page);
    await openSection(page, "showcase-pages-x");
  });

  test("both forms build, one from xmlpage and one from JSX", async ({ page }) => {
    for (const id of ["pages-xml", "pages-jsx"]) {
      const form = page.getByTestId(id);
      await expect(form.locator("input").first()).toHaveValue("Sample");
      await expect(form.locator("check-x")).toHaveCount(1);
    }
  });

  test("an edit in the xmlpage form shows in the JSX form", async ({ page }) => {
    const xmlName = page.getByTestId("pages-xml").locator("input").first();
    await xmlName.click();
    await xmlName.fill("Shared");
    await xmlName.press("Enter");

    await expect.poll(() => docValue(page, "formName")).toBe("Shared");
    await expect(page.getByTestId("pages-jsx").locator("input").first()).toHaveValue("Shared");
  });

  test("an edit in the JSX form shows in the xmlpage form", async ({ page }) => {
    // the form is built once the text box shows the document's value
    await expect(page.getByTestId("pages-jsx").locator("input").first()).toHaveValue("Sample");
    const check = page.getByTestId("pages-jsx").locator("check-x");
    await expect
      .poll(() => check.evaluate((el) => (el as unknown as { value: boolean }).value))
      .toBe(true);
    await check.hover();
    await check.click();

    await expect.poll(() => docValue(page, "formEnabled")).toBe(false);
    await expect
      .poll(() =>
        page
          .getByTestId("pages-xml")
          .locator("check-x")
          .evaluate((el) => (el as unknown as { value: boolean }).value)
      )
      .toBe(false);
  });
});
