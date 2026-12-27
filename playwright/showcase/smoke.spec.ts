import { expect, test } from "@playwright/test";
import { openShowcase } from "./open";

test.describe("showcase", () => {
  test("opens with no console error and shows the About section", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await openShowcase(page);

    await expect(page.locator("showcase-about-x")).toHaveCount(1);
    await expect(page.getByText("Path.UX Showcase")).toBeVisible();
    expect(errors).toEqual([]);
  });
});
