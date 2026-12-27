import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { memoryPickers, openSection, run, type ShowcaseWindow } from "./app";

const docValue = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as ShowcaseWindow).C.doc[k], key);

test.describe("the showcase rich text section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.addInitScript(memoryPickers);
    await openShowcase(page);
    await openSection(page, "showcase-richtext-x");
  });

  test("typing into the plain field writes the property, and Undo restores it", async ({
    page,
  }) => {
    const before = await docValue(page, "richText");
    const block = page.getByTestId("rich-plain").locator("[data-doc-block]").first();
    await block.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" More.");

    await expect.poll(() => docValue(page, "richText")).toBe(`${before} More.`);

    await page.evaluate(() => (window as unknown as ShowcaseWindow).C.toolstack.undo());
    await expect.poll(() => docValue(page, "richText")).toBe(before);
  });

  test("the markdown field renders its source and writes edits back as markdown", async ({
    page,
  }) => {
    const field = page.getByTestId("rich-markdown");
    await expect(field.locator("h1")).toHaveText("Notes");

    await field.locator("[data-doc-block]", { hasText: "bound" }).first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Added.");

    await expect.poll(async () => String(await docValue(page, "markdown"))).toContain("Added.");
    expect(String(await docValue(page, "markdown"))).toContain("# Notes");
  });

  test("a markdown edit survives Save and Open", async ({ page }) => {
    const field = page.getByTestId("rich-markdown");
    await field.locator("[data-doc-block]", { hasText: "bound" }).first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Persisted.");
    await expect.poll(async () => String(await docValue(page, "markdown"))).toContain("Persisted.");

    await run(page, "app.save()");
    await run(page, "app.new()");
    await expect
      .poll(async () => String(await docValue(page, "markdown")))
      .not.toContain("Persisted.");

    await run(page, "app.open()");
    await expect.poll(async () => String(await docValue(page, "markdown"))).toContain("Persisted.");
  });
});
