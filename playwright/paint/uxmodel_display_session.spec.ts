import { expect, test, type Page } from "@playwright/test";

import { nextFrames } from "./app";
import { boundAt } from "./uxmodel_dom";
import { check } from "../../scripts/uxmodel/check";
import {
  finishSession,
  findingLines,
  readApp,
  startSession,
  step,
  type AppRead,
} from "./uxmodel_review_session";

// The adapter declares that a control on a read-only property writes nothing, and the rules hold
// the displays' inputs to that. A refused write used to mark the document unsaved, until the
// library stopped building a step for a read-only edit (J97), so each input is checked for a mark

let app: AppRead;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  await page.close();
});

/** Opens the Properties editor's Document tab, where the width and height displays are. */
async function documentTab(page: Page) {
  await page.evaluate(() => {
    type Bar = { getTab(name: string): unknown; setActive(tab: unknown): void };
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    for (const el of all(document)) {
      const bar = el.tagName.toLowerCase() === "tabbar-x" ? (el as unknown as Bar) : undefined;
      const tab = bar?.getTab("Document");
      if (tab !== undefined) {
        bar!.setActive(tab);
      }
    }
  });
  await nextFrames(page);
}

const docState = (page: Page) =>
  page.evaluate(() => {
    type App = {
      doc: { width: number; height: number };
      api: { getValue(ctx: unknown, path: string): unknown };
      toolstack: { length: number; marks: number };
    };
    const C = (window as unknown as { C: App }).C;
    return {
      width  : C.doc.width,
      height : C.doc.height,
      unsaved: C.api.getValue(C, "doc.unsaved"),
      steps  : C.toolstack.length,
      marks  : C.toolstack.marks,
    };
  });

/** Where the left end arrow of the slider bound to `path` is. */
const leftArrowAt = (page: Page, path: string) =>
  page.evaluate((path) => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const el = all(document).find(
      (e) => e.getAttribute("datapath") === path && e.checkVisibility()
    );
    const rect = el!.getBoundingClientRect();
    return { x: rect.left + 6, y: rect.top + rect.height / 2 };
  }, path);

test("the width and height fields are disabled and show 1024 and 768", async ({ page }) => {
  await startSession(page, app, () => documentTab(page));
  const fields = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    type Field = Element & { disabled: boolean; text?: string };
    return ["doc.width", "doc.height"].map((path) =>
      all(document)
        .filter((e) => e.getAttribute("datapath") === path && e.checkVisibility())
        .map((e) => {
          const field = e as Field;
          return { tag: e.tagName.toLowerCase(), disabled: field.disabled, text: field.text };
        })
    );
  });
  for (const [i, shown] of ["1024", "768"].entries()) {
    expect(fields[i].length).toBeGreaterThan(0);
    expect(fields[i].every((f) => f.disabled)).toBe(true);
    expect(fields[i].find((f) => f.tag === "textbox-x")?.text).toBe(shown);
  }
});

test("drags, an end arrow, digits typed and a value pasted into the width and height displays change nothing", async ({
  page,
}) => {
  await startSession(page, app, () => documentTab(page));
  const before = await docState(page);
  expect(before.unsaved).toBe(false);
  // each input is checked on its own, since one that marked the document would hide the next
  const input = async (name: string, run: () => Promise<unknown>) => {
    const marks = (await docState(page)).marks;
    await step(page, run);
    expect.soft((await docState(page)).marks, `${name} marked the document`).toBe(marks);
  };
  // a read-only number gets its slider disabled; a leftward drag would try a write, where a
  // rightward one of the same length would not
  for (const path of ["doc.width", "doc.height"]) {
    const at = await boundAt(page, path);
    await page.mouse.move(at.x, at.y);
    await input(`a drag on ${path}`, async () => {
      await page.mouse.down();
      await page.mouse.move(at.x - 40, at.y, { steps: 4 });
      await page.mouse.up();
    });
  }
  const arrow = await leftArrowAt(page, "doc.width");
  await page.mouse.move(arrow.x, arrow.y);
  await input("a click on the width's left arrow", () => page.mouse.click(arrow.x, arrow.y));
  // a digit typed into the width's text box, ended once by Enter and once by Tab
  const box = await boundAt(page, "doc.width", "textbox-x");
  for (const end of ["Enter", "Tab"]) {
    await page.mouse.move(box.x, box.y);
    await step(page, () => page.mouse.dblclick(box.x, box.y));
    for (const chord of ["9", end]) {
      await input(`9 then ${end}: ${chord}`, () => page.keyboard.press(chord));
    }
  }
  // a value pasted into the width's text box, then Enter
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("77"));
  await page.mouse.move(box.x, box.y);
  await step(page, () => page.mouse.dblclick(box.x, box.y));
  for (const chord of ["Control+v", "Enter"]) {
    await input(`a paste: ${chord}`, () => page.keyboard.press(chord));
  }
  expect(await docState(page)).toEqual(before);
  const done = await finishSession(page, app, "display inputs", /^edit /);
  const takers = done.trace.map((event) => event.takenBy);
  expect(takers).toContain("control paint_properties/prop:doc.width");
  expect(takers).toContain("control paint_properties/prop:doc.height");
  expect(takers).toContain("field paint_properties/prop:doc.width");
  const keeps = check(
    done.model,
    {
      name : "displays",
      rules: [
        {
          kind : "trace",
          id   : "displays.keep",
          why  : "An input changes only what it declares.",
          at   : {},
          keeps: { all: true, exceptWrites: true },
        },
      ],
    },
    { trace: done.trace }
  );
  const violated = [...done.findings, ...keeps].filter((f) => f.status === "violated");
  expect(findingLines(violated)).toEqual([]);
});
