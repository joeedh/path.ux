import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { openSection } from "./app";

/** Opens the Variables panel, which starts closed and builds its rows when opened. */
function openVariables(page: Page) {
  return page.evaluate(() => {
    const walk = (root: Document | ShadowRoot): boolean => {
      for (const el of root.querySelectorAll("*")) {
        const panel = el as Element & { closed?: boolean; flushUpdate?(): void };
        if (el.getAttribute("label") === "Variables" && typeof panel.closed === "boolean") {
          panel.closed = false;
          panel.flushUpdate?.();
          return true;
        }
        if (el.shadowRoot && walk(el.shadowRoot)) return true;
      }
      return false;
    };
    return walk(document);
  });
}

/** What a user does to the `radius` variable's slider: set its value and raise its change. */
function setRadius(page: Page, value: number) {
  return page.evaluate((v) => {
    type Slider = Element & { value: number; on_change?: () => void };
    const walk = (root: Document | ShadowRoot): Slider | undefined => {
      for (const el of root.querySelectorAll("numslider-textbox-x")) {
        // the variables panel's only number slider holds the radius, which starts at 4
        if ((el as Slider).value === 4) return el as Slider;
      }
      for (const el of root.querySelectorAll("*")) {
        const found = el.shadowRoot ? walk(el.shadowRoot) : undefined;
        if (found) return found;
      }
      return undefined;
    };
    const slider = walk(document)!;
    slider.value = v;
    slider.on_change?.();
  }, value);
}

test.describe("the showcase theme editor section", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1300, height: 900 });
    await openShowcase(page);
    await openSection(page, "showcase-themeeditor-x");
  });

  test("an edited variable repaints the live theme and is exported", async ({ page }) => {
    const editor = page.getByTestId("theme-editor");
    const radius = () =>
      editor.evaluate((el) =>
        (el as unknown as { getDefault(k: string): number }).getDefault("border-radius")
      );

    expect(await radius()).toBe(4);

    expect(await openVariables(page)).toBe(true);
    await setRadius(page, 12);
    await expect.poll(radius).toBe(12);

    const download = page.waitForEvent("download");
    await page.getByTestId("theme-export").click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("theme.ts");

    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const source = Buffer.concat(chunks).toString("utf8");

    expect(source).toMatch(/radius\s*:\s*12/);
    await expect(page.getByTestId("theme-status")).toHaveText(/Exported theme\.ts/);
  });
});
