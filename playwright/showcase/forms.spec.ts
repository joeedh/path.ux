import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection, type ShowcaseWindow } from "./app";

const docValue = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as ShowcaseWindow).C.doc[k], key);

test.describe("the showcase forms section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await openShowcase(page);
    await openSection(page, "showcase-forms-x");
  });

  test("each property gets the widget its type asks for", async ({ page }) => {
    const tags = await Promise.all(
      ["form-name", "form-count", "form-strength", "form-mode", "form-enabled", "form-color"].map(
        (id) => page.getByTestId(id).evaluate((el) => el.tagName.toLowerCase())
      )
    );
    expect(tags[0]).toMatch(/textbox/);
    expect(tags[1]).toMatch(/slider/);
    expect(tags[2]).toMatch(/slider/);
    expect(tags[3]).toMatch(/enum|dropbox/);
    expect(tags[4]).toBe("check-x");
    expect(tags[5]).toMatch(/color/);
  });

  test("a text box edit reaches the document and the read-back label, and Undo reverts it", async ({
    page,
  }) => {
    const input = page.getByTestId("form-name").locator("input").first();
    await input.click();
    await input.fill("Renamed");
    await input.press("Enter");

    await expect.poll(() => docValue(page, "formName")).toBe("Renamed");
    await expect(page.getByTestId("form-name-label")).toHaveText(/Renamed/);

    await page.evaluate(() => (window as unknown as ShowcaseWindow).C.toolstack.undo());
    await expect.poll(() => docValue(page, "formName")).toBe("Sample");
  });

  test("the enum dropdown sets the mode", async ({ page }) => {
    await page.getByTestId("form-mode").click();
    await page.getByText("Precise", { exact: true }).click();

    await expect.poll(() => docValue(page, "formMode")).toBe(2);
  });
});
