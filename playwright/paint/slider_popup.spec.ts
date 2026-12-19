import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { expect, nextFrames, screenPasses, test } from "./app";
import { modelValue, stackTop } from "./field_drag";
import { touchScreen } from "./gestures";
import { gotoApp } from "./spec_traces";
import { openPhoneSheet } from "./phone_sheet_open";

// A number slider on a phone is a trigger that opens a floating panel: one undo step a session,
// a press outside closes it and goes no further, and a scroll that starts on a trigger opens
// nothing. Run `pnpm run build` first

// a phone in either project, as the other touch specs do
test.use({ viewport: { width: 393, height: 727 }, hasTouch: true, isMobile: true });

type Box = { x: number; y: number; width: number; height: number };
type SliderWindow = {
  C: {
    api: { setValue(ctx: unknown, path: string, value: unknown): void };
    tools: { activeBrush: number };
    toolstack: { undo(): Promise<void> };
  };
};

/** Turns on undo for brush settings and gives the active brush's radius path. */
async function setUp(page: Page) {
  await gotoApp(page, `${PAINT_PAGE}?mobile=1`);
  await page.waitForFunction(() => {
    const C = (window as unknown as { C?: { screen?: { sareas: { area?: unknown }[] } } }).C;
    return C?.screen?.sareas.some((s) => s.area);
  });
  await nextFrames(page);
  // the brush's sliders are in the Properties sheet
  await openPhoneSheet(page, "properties");
  const path = await page.evaluate(() => {
    const C = (window as unknown as SliderWindow).C;
    C.api.setValue(C, "settings.brushUndo", true);
    return `tools.brushes[${C.tools.activeBrush}].radius`;
  });
  // the switch rebuilds the brush panel, sliders and all
  await screenPasses(page, 3);
  return path;
}

// an element matched by `test`, searched through shadow roots; its box, or undefined
function find(page: Page, kind: "trigger" | "panel" | "part", name: string) {
  return page.evaluate(
    ([kind, name]) => {
      const walk = (root: Document | ShadowRoot): HTMLElement | undefined => {
        for (const el of root.querySelectorAll<HTMLElement>("*")) {
          const ok =
            kind === "trigger"
              ? el.tagName === "NUMSLIDER-TRIGGER-X" &&
                el.shadowRoot?.querySelector("[role=slider]")?.getAttribute("aria-label") === name
              : kind === "panel"
                ? el.tagName === "SLIDER-PANEL-X"
                : el.closest("slider-panel-x") === null &&
                  (el.getRootNode() as ShadowRoot).host?.tagName === "SLIDER-PANEL-X" &&
                  (el.getAttribute("aria-label") === name ||
                    el.tagName === name ||
                    (el.childElementCount === 0 && el.textContent === name));
          if (ok && el.getBoundingClientRect().width > 0) {
            return el;
          }
          const inner = el.shadowRoot && walk(el.shadowRoot);
          if (inner) {
            return inner;
          }
        }
        return undefined;
      };
      const r = walk(document)?.getBoundingClientRect();
      return r && { x: r.x, y: r.y, width: r.width, height: r.height };
    },
    [kind, name] as const
  );
}

// a point inside `box` that lies on the screen
const inside = (box: Box) => ({
  x: Math.min(box.x + Math.min(40, box.width / 2), 380),
  y: box.y + box.height / 2,
});

async function tap(page: Page, box: Box | undefined) {
  expect(box).toBeDefined();
  const at = inside(box!);
  await page.touchscreen.tap(at.x, at.y);
  await screenPasses(page);
}

const radiusTrigger = (page: Page) => find(page, "trigger", "Radius");

test("a session: drag, step and a typed value, and one undo takes them all back", async ({
  page,
}) => {
  const path = await setUp(page);
  const start = (await modelValue(page, path)) as number;
  const before = await stackTop(page);

  await tap(page, await radiusTrigger(page));
  expect(await find(page, "panel", "")).toBeDefined();
  expect(await modelValue(page, path)).toBe(start);

  // the ruler: a finger drags it left, and the value climbs
  const ruler = (await find(page, "part", "SLIDER-RULER-X"))!;
  const touch = await touchScreen(page);
  const y = ruler.y + ruler.height / 2;
  await touch.start({ x: ruler.x + ruler.width - 20, y });
  for (let i = 1; i <= 8; i++) {
    await touch.move({ x: ruler.x + ruler.width - 20 - i * 20, y });
    await nextFrames(page);
  }
  await touch.end();
  await screenPasses(page);
  const dragged = (await modelValue(page, path)) as number;
  expect(dragged).not.toBe(start);

  await tap(page, await find(page, "part", `Increase by 1`));
  expect(await modelValue(page, path)).toBe(dragged + 1);

  await tap(page, await find(page, "part", "INPUT"));
  await page.keyboard.press("Control+A");
  await page.keyboard.type("40");
  await page.keyboard.press("Enter");
  await screenPasses(page);
  expect(await modelValue(page, path)).toBe(40);

  await tap(page, await find(page, "part", "Done"));
  expect(await find(page, "panel", "")).toBeUndefined();
  expect((await stackTop(page)) - before).toBe(1);

  await page.evaluate(() => (window as unknown as SliderWindow).C.toolstack.undo());
  await screenPasses(page);
  expect(await modelValue(page, path)).toBe(start);
});

test("a press on the canvas while a panel is open closes it and paints nothing", async ({
  page,
}) => {
  await setUp(page);
  await tap(page, await radiusTrigger(page));
  const before = await stackTop(page);
  // the canvas, above the Properties sheet the panel floats over
  await page.touchscreen.tap(120, 120);
  await screenPasses(page);
  expect(await find(page, "panel", "")).toBeUndefined();
  expect(await stackTop(page)).toBe(before);
});

test("a press on another trigger while a panel is open opens that one", async ({ page }) => {
  await setUp(page);
  // the panel opens below Strength, and Radius sits above it
  await tap(page, await find(page, "trigger", "Strength"));
  await tap(page, await radiusTrigger(page));
  const title = await page.evaluate(() => {
    const walk = (root: Document | ShadowRoot): Element | undefined => {
      for (const el of root.querySelectorAll("*")) {
        if (el.tagName === "SLIDER-PANEL-X") {
          return el;
        }
        const inner = el.shadowRoot && walk(el.shadowRoot);
        if (inner) {
          return inner;
        }
      }
      return undefined;
    };
    return walk(document)?.shadowRoot?.querySelector("[role=dialog]")?.getAttribute("aria-label");
  });
  expect(title).toBe("Radius");
});

test("a finger that moves off a trigger before it lifts opens nothing", async ({ page }) => {
  await setUp(page);
  const box = (await radiusTrigger(page))!;
  const at = inside(box);
  const touch = await touchScreen(page);
  await touch.start(at);
  for (let i = 1; i <= 6; i++) {
    await touch.move({ x: at.x, y: at.y + i * 20 });
    await nextFrames(page);
  }
  await touch.end();
  await screenPasses(page);
  expect(await find(page, "panel", "")).toBeUndefined();
});
