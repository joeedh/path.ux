import type { Page } from "@playwright/test";

import { expect, openApp, screenPasses, test } from "./app";

// The desktop's Properties editor: its settings are as wide as its pane, and stay so when the pane
// is resized. Run `pnpm run build` first

type AreaWindow = {
  C: { api: { execTool(ctx: unknown, path: string): Promise<unknown> } };
};

/** The pane's inner width, and the width of what the settings hold, in CSS pixels. */
function widths(page: Page) {
  return page.evaluate(() => {
    const all = (root: Element): Element[] =>
      [...(root.shadowRoot?.children ?? []), ...root.children].flatMap((el) => [el, ...all(el)]);
    const editor = all(document.body).find((el) => el.localName === "paint-properties-editor-x")!;
    const parts = all(editor);
    const width = (test: (el: Element) => boolean) =>
      Math.round(parts.find(test)?.getBoundingClientRect().width ?? 0);
    const curve = parts.find((el) => el.localName === "curve-widget-x");
    return {
      pane : Math.round(editor.getBoundingClientRect().width),
      // the area's own tab bar holds an empty one
      tabs : width((el) => el.localName === "tab-item-container-x" && el.clientWidth > 0),
      list : width((el) => el.localName === "listbox-x"),
      name : width((el) => /\.name$/.test(el.getAttribute("datapath") ?? "")),
      curve: Math.round(
        curve?.shadowRoot?.querySelector("canvas")?.getBoundingClientRect().width ?? 0
      ),
    };
  });
}

test("the brush's settings fill the pane, and follow it when it is resized", async ({ page }) => {
  for (const size of [1280, 1800, 1000]) {
    await page.setViewportSize({ width: size, height: 800 });
    if (size === 1280) {
      await openApp(page);
    }
    await screenPasses(page, 3);
    const { pane, tabs, list, name, curve } = await widths(page);
    expect(pane).toBeGreaterThan(150);
    // the pane has 8 px of padding on each side
    expect([size, tabs, list, name]).toEqual([size, pane - 16, pane - 16, pane - 16]);
    expect(curve).toBe(Math.min(pane - 16, 256));
  }
});

test("a text box draws one border", async ({ page }) => {
  await openApp(page);
  await screenPasses(page);
  const name = page.locator("paint-properties-editor-x textbox-x").first();
  const borders = await name.evaluate((el) => [
    getComputedStyle(el).borderTopWidth,
    getComputedStyle(el.shadowRoot!.querySelector("input")!).borderTopWidth,
  ]);
  expect(borders).toEqual(["1px", "0px"]);
});

test("the shape's panels fill the pane", async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => {
    const C = (window as unknown as AreaWindow).C;
    await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
  });
  await screenPasses(page);
  const { pane, tabs } = await widths(page);
  const panel = await page
    .locator("paint-properties-editor-x panel-contents-x")
    .first()
    .boundingBox();
  expect(tabs).toBe(pane - 16);
  expect(Math.round(panel!.width)).toBe(tabs);
});
