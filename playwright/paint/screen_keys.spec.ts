import { type Page } from "@playwright/test";

import { expect, nextFrames, openApp, screenPasses, test } from "./app";
import { brushFieldAt, openRows } from "./uxmodel_dom";

// F5: the tool keys sit on the screen keymap, which the library tries after the area's own keys.
// A focused text field still takes every key, and an open menu still takes its own keys

type KeysWindow = {
  C: {
    tools: { mode: number; shapeTool: number; brush: { radius: number } };
    doc: { layers: { id: number; name: string }[] };
  };
};

type Tools = { mode: number; shapeTool: number; radius: number; layers: number };

function tools(page: Page): Promise<Tools> {
  return page.evaluate(() => {
    const C = (window as unknown as KeysWindow).C;
    return {
      mode     : C.tools.mode,
      shapeTool: C.tools.shapeTool,
      radius   : C.tools.brush.radius,
      layers   : C.doc.layers.length,
    };
  });
}

test("a key typed in a layer's name field goes to the field", async ({ page }) => {
  await openApp(page);
  const before = await tools(page);
  const id = await page.evaluate(() => (window as unknown as KeysWindow).C.doc.layers[0].id);
  await page.locator(`paint-layer-list-x [data-layer-id="${id}"] [data-name]`).dblclick();
  const input = page.locator("paint-layer-list-x input");
  await input.fill("");
  for (const key of ["v", "]", "s", "b"]) {
    await page.keyboard.press(key);
  }
  await expect(input).toHaveValue("v]sb");
  expect(await tools(page)).toEqual(before);
  await input.press("Enter");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as KeysWindow).C.doc.layers[0].name))
    .toBe("v]sb");
});

// Tabs no longer take the focus on a click (stage 5.7), so the focus a field had must still go when
// a tab switch takes its pane away; a field that kept it would leave the screen's keys dead
test("a key after switching away from a tab with a focused field reaches the tools", async ({
  page,
}) => {
  await openApp(page);
  const field = await brushFieldAt(page, "name");
  await page.mouse.click(field.x, field.y);
  await nextFrames(page);
  const focused = () =>
    page.evaluate(() => {
      let active = document.activeElement;
      while (active?.shadowRoot?.activeElement) {
        active = active.shadowRoot.activeElement;
      }
      return active?.tagName;
    });
  expect(await focused()).toBe("INPUT");
  const documentTab = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    type Tab = { name: string; pos: number[]; size: number[] };
    type Bar = Element & { tabs: Tab[]; canvas: HTMLCanvasElement; getDPI(): number };
    const bar = all(document).find(
      (el) => el.tagName === "TABBAR-X" && (el as Bar).tabs.some((t) => t.name === "Document")
    ) as Bar;
    const tab = bar.tabs.find((t) => t.name === "Document")!;
    const r = bar.canvas.getBoundingClientRect();
    const dpi = bar.getDPI();
    return {
      x: r.x + (tab.pos[0] + tab.size[0] / 2) / dpi,
      y: r.y + (tab.pos[1] + tab.size[1] / 2) / dpi,
    };
  });
  await page.mouse.click(documentTab.x, documentTab.y);
  await screenPasses(page);
  expect(await focused()).not.toBe("INPUT");

  const before = await tools(page);
  await page.keyboard.press("]");
  await screenPasses(page);
  expect((await tools(page)).radius).toBeGreaterThan(before.radius);
});

// With a menu open a screen key runs as it does with none: the library's Ctrl+Z always did, and
// B, V and the tool keys are screen keys since F5. An inert key runs nothing, and the menu stays
// open for all of them. The wrangler takes the menu's own keys first (review 58)
type MenuCase = {
  key: string;
  // what the key changes, from the state with the Edit menu just open
  change: Partial<Tools>;
  // the first row of the menu open afterwards, or none
  menu: string | undefined;
};
const EDIT = "app.undo()";
const UNDONE = { layers: 1 };
const MENU_KEYS: MenuCase[] = [
  { key: "ArrowDown", change: {}, menu: EDIT },
  { key: "ArrowLeft", change: {}, menu: "paint.new()" },
  { key: "ArrowRight", change: {}, menu: "shape.select_all()" },
  // the pointer rests on Undo, the first row
  { key: "Enter", change: UNDONE, menu: undefined },
  { key: "Escape", change: {}, menu: undefined },
];
const CASES: Record<"paint" | "shape", MenuCase[]> = {
  paint: [
    { key: "b", change: {}, menu: EDIT },
    { key: "v", change: { mode: 1 }, menu: EDIT },
    { key: "[", change: { radius: 10 }, menu: EDIT },
    { key: "]", change: { radius: 14 }, menu: EDIT },
    { key: "Control+d", change: {}, menu: EDIT },
    { key: "Control+z", change: UNDONE, menu: EDIT },
    ...MENU_KEYS,
  ],
  shape: [
    { key: "b", change: { mode: 0 }, menu: EDIT },
    { key: "v", change: {}, menu: EDIT },
    { key: "s", change: { shapeTool: 0 }, menu: EDIT },
    { key: "r", change: { shapeTool: 1 }, menu: EDIT },
    { key: "e", change: { shapeTool: 2 }, menu: EDIT },
    { key: "l", change: { shapeTool: 3 }, menu: EDIT },
    { key: "Control+d", change: {}, menu: EDIT },
    { key: "Control+z", change: UNDONE, menu: EDIT },
    ...MENU_KEYS,
  ],
};

// a spec trace is named from the title's letters, so a bracket is spelt out
const named = (key: string) => ({ "[": "BracketLeft", "]": "BracketRight" })[key] ?? key;

for (const mode of ["paint", "shape"] as const) {
  for (const { key, change, menu } of CASES[mode]) {
    test(`with the Edit menu open in ${mode} mode, ${named(key)}`, async ({ page }) => {
      await openApp(page);
      if (mode === "shape") {
        await page.keyboard.press("v");
      }
      // a step for Ctrl+Z and Undo to take back
      await page.keyboard.press("Control+Shift+n");
      await nextFrames(page);
      const edit = page.locator('dropbox-x[name="Edit"]');
      await edit.click();
      await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
      const box = await edit.boundingBox();
      await page.mouse.move(box!.x + 20, box!.y + box!.height + 30);
      await nextFrames(page);

      const before = await tools(page);
      await page.keyboard.press(key);
      await screenPasses(page);
      expect(await tools(page)).toEqual({ ...before, ...change });
      expect((await openRows(page))[0]).toBe(menu);
    });
  }
}

// F7 takes only the keys an app keymap binds; the browser's own keys still reach the browser
test("keys no keymap binds are let through to the browser", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => {
    const seen: [string, boolean][] = [];
    (window as unknown as { seenKeys: typeof seen }).seenKeys = seen;
    // raw-listener: records, last of all, whether the app prevented a key; stops a reload
    window.addEventListener("keydown", (e) => {
      seen.push([e.key, e.defaultPrevented]);
      e.preventDefault();
    });
  });
  for (const area of ["paint-properties-editor-x", "paint-layers-editor-x"]) {
    const box = await page.locator(area).boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height - 10);
    await nextFrames(page);
    for (const chord of ["Tab", "F5", "Control+r", "F12", "Control+Shift+I", "Control+a"]) {
      await page.keyboard.press(chord);
    }
  }
  const seen = await page.evaluate(
    () => (window as unknown as { seenKeys: [string, boolean][] }).seenKeys
  );
  const pairs = seen.filter(([key]) => !["Control", "Shift"].includes(key));
  // Ctrl+A is bound by shape mode, and taken by an inert entry in paint mode
  expect(pairs).toEqual(
    [0, 1].flatMap(() => [
      ["Tab", false],
      ["F5", false],
      ["r", false],
      ["F12", false],
      ["I", false],
      ["a", true],
    ])
  );
});
