import { type Page } from "@playwright/test";

import { nextFrames, screenPasses } from "./app";
import { boundAt } from "./uxmodel_dom";

// A drag on a number field's slider, read move by move against the model

type FieldWindow = {
  C: {
    api: { getValue(ctx: unknown, path: string): unknown };
    toolstack: { cur: number };
  };
};

/** The model's value at `path`, as a number. */
export const modelValue = (page: Page, path: string) =>
  page.evaluate((path) => {
    const C = (window as unknown as FieldWindow).C;
    return Number(C.api.getValue(C, path));
  }, path);

/** The index of the toolstack's head, which counts the undo steps taken. */
export const stackTop = (page: Page) =>
  page.evaluate(() => (window as unknown as FieldWindow).C.toolstack.cur);

/** The value the visible slider of the field bound to `path` shows. */
export const sliderValue = (page: Page, path: string) =>
  page.evaluate((path) => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const field = all(document).find(
      (el) =>
        el.tagName.toLowerCase() === "numslider-textbox-x" &&
        el.getAttribute("datapath") === path &&
        (el as HTMLElement).checkVisibility()
    ) as (Element & { numslider: { value: number } }) | undefined;
    if (field === undefined) {
      throw new Error(`no visible number field is bound to ${path}`);
    }
    return field.numslider.value;
  }, path);

/**
 * Drags the slider of the field bound to `path` over `moves` moves of `stride` pixels, one a
 * frame, and reads the model and the slider at the middle move and after the release.
 */
export async function dragField(page: Page, path: string, moves = 6, stride = 12) {
  const at = await boundAt(page, path, "numslider-x");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  let middle = { model: NaN, slider: NaN };
  for (let i = 1; i <= moves; i++) {
    await page.mouse.move(at.x + i * stride, at.y);
    await nextFrames(page);
    if (i === Math.ceil(moves / 2)) {
      middle = { model: await modelValue(page, path), slider: await sliderValue(page, path) };
    }
  }
  await page.mouse.up();
  await screenPasses(page);
  const end = { model: await modelValue(page, path), slider: await sliderValue(page, path) };
  return { middle, end };
}

/** Collects the page's console errors and uncaught exceptions from now on. */
export function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  return errors;
}
