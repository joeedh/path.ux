import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { docToPage, expect, memoryPickers, nextFrames, screenPasses, test } from "./app";
import { Fingers } from "./gestures";
import { gotoApp } from "./spec_traces";

// Stage 4 of the touch shell: on a phone the screen is a top bar, the canvas with no header, and
// a main bar. Run `pnpm run build` first

test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type Area = {
  constructor: { define(): { areaname: string } };
  header?: { isConnected: boolean };
  panX: number;
  panY: number;
  zoom: number;
  setView(panX: number, panY: number, zoom: number): void;
};
type SArea = { area?: Area; switchEditor(cls: unknown, opts?: object): void };
type ShellWindow = {
  C: {
    screen: { sareas: SArea[] };
    toolstack: { cur: number };
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
    state: {
      saveFileSync(objects: undefined, args: object): unknown;
      loadFileSync(data: unknown, args: object): unknown;
      showNotice(text: string): void;
    };
  };
};

async function open(page: Page) {
  await page.addInitScript(memoryPickers);
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForFunction(() => {
    const C = (window as unknown as Partial<ShellWindow>).C;
    return C?.screen?.sareas.some((s) => s.area?.constructor.define().areaname === "paint_canvas");
  });
  await screenPasses(page);
}

/** The screen's areas by name, top to bottom. */
function areaNames(page: Page) {
  return page.evaluate(() =>
    (window as unknown as ShellWindow).C.screen.sareas.map(
      (s) => s.area?.constructor.define().areaname
    )
  );
}

/** Every element on the page, through the shadow roots, that `match` accepts. */
function countDeep(page: Page, kind: "help" | "header") {
  return page.evaluate((kind) => {
    let count = 0;
    const visit = (root: ParentNode) => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        const described = el as Element & { description?: string };
        const text = described.description ?? "";
        if (kind === "help" && el.tagName.toLowerCase().startsWith("iconbutton")) {
          count += text.startsWith("Point at a control") ? 1 : 0;
        }
        if (kind === "header" && el.tagName.toLowerCase().startsWith("area-docker")) {
          count++;
        }
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
      }
    };
    visit(document);
    return count;
  }, kind);
}

/** The centre of the main bar tile whose word is `word`. */
function tileAt(page: Page, word: string) {
  return page.evaluate((word) => {
    const visit = (root: ParentNode): Element | undefined => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (
          el.tagName.toLowerCase().startsWith("label") &&
          (el as { text?: string }).text === word
        ) {
          return el;
        }
        const inner = el.shadowRoot && visit(el.shadowRoot);
        if (inner) {
          return inner;
        }
      }
      return undefined;
    };
    const label = visit(document)!;
    const r = label.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, word);
}

/** The text the page shows, through the shadow roots. */
function pageText(page: Page) {
  return page.evaluate(() => {
    const parts: string[] = [];
    const visit = (root: ParentNode) => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        const text = (el as { text?: unknown }).text;
        if (typeof text === "string") {
          parts.push(text);
        }
        for (const node of Array.from(el.childNodes)) {
          if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
            parts.push(node.textContent.trim());
          }
        }
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
      }
    };
    visit(document);
    return parts.join("\n");
  });
}

function undoCursor(page: Page) {
  return page.evaluate(() => (window as unknown as ShellWindow).C.toolstack.cur);
}

test("the screen is the top bar, the canvas and the main bar, with no menu bar or header", async ({
  page,
}) => {
  await open(page);
  expect(await areaNames(page)).toEqual([
    "paint_phone_top_bar",
    "paint_canvas",
    "paint_phone_main_bar",
  ]);
  const canvasHeader = await page.evaluate(
    () => (window as unknown as ShellWindow).C.screen.sareas[1].area?.header?.isConnected
  );
  expect(canvasHeader).toBe(false);
  expect(await countDeep(page, "header")).toBe(0);
  expect(await countDeep(page, "help")).toBe(1);
});

test("a stroke, then Undo and Redo by a tap on their tiles", async ({ page }) => {
  await open(page);
  const fingers = await Fingers.on(page);
  const a = await docToPage(page, 200, 200);
  const start = await undoCursor(page);

  await fingers.press(1, a);
  for (let i = 1; i <= 6; i++) {
    await fingers.move({ 1: { x: a.x + i * 10, y: a.y + i * 4 } });
  }
  await fingers.lift(1);
  await nextFrames(page);
  expect(await undoCursor(page)).toBe(start + 1);

  // the word, not the icon: the whole tile is the target
  await page.touchscreen.tap(...(Object.values(await tileAt(page, "Undo")) as [number, number]));
  await nextFrames(page);
  expect(await undoCursor(page)).toBe(start);

  await page.touchscreen.tap(...(Object.values(await tileAt(page, "Redo")) as [number, number]));
  await nextFrames(page);
  expect(await undoCursor(page)).toBe(start + 1);
});

test("two fingers spread on the canvas still zoom it", async ({ page }) => {
  await open(page);
  const fingers = await Fingers.on(page);
  const zoom = () =>
    page.evaluate(() => (window as unknown as ShellWindow).C.screen.sareas[1].area!.zoom);
  const before = await zoom();
  const a = await docToPage(page, 300, 300);
  const b = await docToPage(page, 400, 300);

  await fingers.press(1, a);
  await fingers.press(2, b);
  for (let i = 1; i <= 5; i++) {
    await fingers.move({ 1: { x: a.x - i * 10, y: a.y }, 2: { x: b.x + i * 10, y: b.y } });
  }
  await fingers.lift(2);
  await fingers.lift(1);
  await nextFrames(page);

  expect(await zoom()).toBeGreaterThan(before * 1.2);
});

test("Save shows its notice and the file's name in the top bar", async ({ page }) => {
  await open(page);
  expect(await pageText(page)).toContain("Untitled");
  await page.evaluate(() => {
    const C = (window as unknown as ShellWindow).C;
    return C.api.execTool(C, "app.save()");
  });
  await expect.poll(() => pageText(page)).toContain("File saved");
  await screenPasses(page);
  expect(await pageText(page)).toContain("drawing.pxpaint");
});

test("the phone layout survives a save and an open", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { state } = (window as unknown as ShellWindow).C;
    state.loadFileSync(state.saveFileSync(undefined, {}), {});
  });
  await screenPasses(page);
  expect(await areaNames(page)).toEqual([
    "paint_phone_top_bar",
    "paint_canvas",
    "paint_phone_main_bar",
  ]);
});

test("a phone layout saved before the bars opens as the phone layout, its view kept", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const C = (window as unknown as ShellWindow).C;
    const [top, canvas, bottom] = C.screen.sareas;
    const cls = canvas.area!.constructor;
    // the bars give way to canvases, as a screen saved before them has no bars
    top.switchEditor(cls, { deleteExisting: true });
    bottom.switchEditor(cls, { deleteExisting: true });
    for (const sarea of C.screen.sareas) {
      sarea.area!.setView(31, 47, 0.5);
    }
    C.state.loadFileSync(C.state.saveFileSync(undefined, {}), {});
  });
  await screenPasses(page);

  expect(await areaNames(page)).toEqual([
    "paint_phone_top_bar",
    "paint_canvas",
    "paint_phone_main_bar",
  ]);
  const kept = await page.evaluate(() => {
    const canvas = (window as unknown as ShellWindow).C.screen.sareas[1].area!;
    return [canvas.panX, canvas.panY, canvas.zoom];
  });
  expect(kept).toEqual([31, 47, 0.5]);
});
