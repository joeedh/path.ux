import { type Page } from "@playwright/test";
import { expect, test } from "./app";
import { PAINT_PAGE } from "../location";

// Paint's touch shell is chosen once at start, by the page's `mobile` flag or a coarse pointer,
// and the library's mobile behaviour follows that one choice. Run `pnpm run build` first

type PaintWindow = { C?: { screen?: unknown } };

async function open(page: Page, query: string) {
  await page.goto(PAINT_PAGE + query);
  await page.waitForFunction(() => (window as unknown as PaintWindow).C?.screen !== undefined);
}

/** The help-picker buttons on the page, through every shadow root. */
function helpButtons(page: Page) {
  return page.evaluate(() => {
    let count = 0;
    const visit = (root: ParentNode) => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        const described = el as Element & { description?: string };
        const text = described.description ?? el.getAttribute("title") ?? "";
        if (
          el.tagName.toLowerCase().startsWith("iconbutton") &&
          text.startsWith("Point at a control")
        ) {
          count++;
        }
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
      }
    };
    visit(document);
    return count;
  });
}

test("the desktop page has no help pickers", async ({ page }) => {
  await open(page, "");
  expect(await helpButtons(page)).toBe(0);
});

test("?mobile=1 turns the touch shell on, and the area headers get help pickers", async ({
  page,
}) => {
  await open(page, "?mobile=1");
  expect(await helpButtons(page)).toBeGreaterThan(0);
});

test("?mobile=0 keeps the desktop shell", async ({ page }) => {
  await open(page, "?mobile=0");
  expect(await helpButtons(page)).toBe(0);
});
