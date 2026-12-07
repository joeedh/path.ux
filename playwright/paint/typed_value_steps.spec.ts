import { type Page } from "@playwright/test";

import { docToPage, expect, nextFrames, screenPasses, test } from "./app";
import { dragField } from "./field_drag";
import { boundAt, typeInto } from "./uxmodel_dom";
import {
  finishSession,
  readApp,
  startSession,
  subjects,
  type AppRead,
} from "./uxmodel_review_session";

// F18 (U25): sessions recorded on the app check paint.typed-value-steps. Honest typing gets a
// result with no finding, and a field planted to write each key or two steps is reported. Run
// `pnpm run build` first

const RULE = "paint.typed-value-steps";

type StepsWindow = {
  C: {
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
    doc: { activeShape: number };
  };
};

/** The pieces of a number field these sessions reach into, to make one misbehave. */
type FieldParts = {
  numslider: { value: number; setValue(value: number): void; undoBreakPoint(): void };
  _textbox: {
    realtime: boolean;
    on_change: ((text: string) => void) | null;
    onend: (ok: boolean) => void;
    undoBreakPoint(): void;
  };
};

let app: AppRead;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  await page.close();
});

/** Records from shape mode with a rectangle active, and answers the paths of its x1 and y1. */
async function session(page: Page) {
  let id = 0;
  await startSession(page, app, async () => {
    id = await page.evaluate(async () => {
      const C = (window as unknown as StepsWindow).C;
      await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
      await C.api.execTool(C, "layer.add(type='VECTOR')");
      await C.api.execTool(C, "shape.add(x1=100 y1=100 x2=300 y2=250)");
      return C.doc.activeShape;
    });
  });
  return { x1: `doc.shapes[${id}].x1`, y1: `doc.shapes[${id}].y1` };
}

async function press(page: Page, key: string) {
  await page.keyboard.press(key);
  await nextFrames(page);
}

/** A key typed with a frame between its press and its release, so the recorder notes both. */
async function slowKey(page: Page, key: string) {
  await page.keyboard.down(key);
  await nextFrames(page);
  await page.keyboard.up(key);
  await nextFrames(page);
}

async function clickCanvas(page: Page) {
  const at = await docToPage(page, 600, 500);
  await page.mouse.click(at.x, at.y);
  await screenPasses(page);
}

async function clickInto(page: Page, path: string) {
  const at = await boundAt(page, path, "textbox-x");
  await page.mouse.click(at.x, at.y);
  await nextFrames(page);
}

/** Runs `change` on the drawn number field bound to `path`, in the page. */
function onField(page: Page, path: string, change: string) {
  return page.evaluate(
    ({ path, change }) => {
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
      ) as unknown as FieldParts;
      const box = field._textbox;
      if (change === "each key") {
        // the inner textbox writes each key again, and a break after each keeps them apart
        box.realtime = true;
        box.on_change = () => box.undoBreakPoint();
      } else {
        // a second undoable write after the value commits, on a generation of its own
        const end = box.onend;
        box.onend = (ok) => {
          end(ok);
          if (ok) {
            field.numslider.setValue(field.numslider.value + 1);
            field.numslider.undoBreakPoint();
          }
        };
      }
    },
    { path, change }
  );
}

/** Ends the session and answers the rule's results by status. */
async function results(page: Page, name: string) {
  await screenPasses(page);
  // a planted session is left out of the views, which are of the app as it is
  // the field's write is a tool the model does not declare, and every input stays waiting on it
  const { findings } = await finishSession(page, app, `typed-steps-${name}`, /./);
  return {
    observed  : subjects(findings, RULE, "observed"),
    violated  : subjects(findings, RULE, "violated"),
    unverified: subjects(findings, RULE, "unverified"),
  };
}

const X1 = /prop:doc\.shapes\[n\]\.x1 from input/;
const Y1 = /prop:doc\.shapes\[n\]\.y1 from input/;

test.describe("honest typing gives a result and no finding", () => {
  test("(a) a click into x1, then two drags on y1: nothing was typed", async ({ page }) => {
    const p = await session(page);
    await clickInto(page, p.x1);
    await dragField(page, p.y1);
    await dragField(page, p.y1);
    expect(await results(page, "a")).toEqual({ observed: [], violated: [], unverified: [] });
  });

  test("(b) typed into x1, a drag on y1 with the focus kept, Enter in x1", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    await dragField(page, p.y1);
    await press(page, "Enter");
    const r = await results(page, "b");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1)]);
  });

  test("(c) type, Enter, type, Enter", async ({ page }) => {
    const p = await session(page);
    for (const text of ["33", "44"]) {
      await typeInto(page, p.x1, text);
      await press(page, "Enter");
    }
    const r = await results(page, "c");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1), expect.stringMatching(X1)]);
  });

  test("(d) typed into x1, a click into y1, typed, Enter", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    await typeInto(page, p.y1, "44");
    await press(page, "Enter");
    const r = await results(page, "d");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1), expect.stringMatching(Y1)]);
  });

  test("(e) type, Escape", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    await press(page, "Escape");
    const r = await results(page, "e");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1)]);
  });

  test("(f) type, a click on the canvas", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    await clickCanvas(page);
    const r = await results(page, "f");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1)]);
  });

  test("(g) type, Tab; type, shift+Tab", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    await press(page, "Tab");
    await typeInto(page, p.y1, "44");
    await press(page, "Shift+Tab");
    const r = await results(page, "g");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1), expect.stringMatching(Y1)]);
  });
});

test.describe("a blur's commit is waited for only until the next input", () => {
  test("type, a click on the canvas, then undo and redo by key", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    await clickCanvas(page);
    await press(page, "Control+z");
    await press(page, "Control+Shift+z");
    const r = await results(page, "undo-redo");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1)]);
  });

  test("type, a click on the canvas, and a new layer by key at once", async ({ page }) => {
    const p = await session(page);
    await typeInto(page, p.x1, "33");
    // the click blurs the field once the panel is rebuilt, and the key comes straight after that
    await clickCanvas(page);
    await page.keyboard.press("Control+Shift+N");
    const r = await results(page, "new-layer");
    expect([r.violated, r.unverified]).toEqual([[], []]);
    expect(r.observed).toEqual([expect.stringMatching(X1)]);
  });
});

test.describe("a field planted to leave more than one step is reported", () => {
  test("(h) a step for each key, with a mouse move and key releases between", async ({ page }) => {
    const p = await session(page);
    await onField(page, p.x1, "each key");
    await clickInto(page, p.x1);
    await press(page, "Control+a");
    await slowKey(page, "3");
    const canvas = await docToPage(page, 600, 500);
    await page.mouse.move(canvas.x, canvas.y);
    await nextFrames(page);
    await slowKey(page, "4");
    await press(page, "Enter");
    expect((await results(page, "planted-h")).violated).toEqual([expect.stringMatching(X1)]);
  });

  test("(i) two steps at Enter", async ({ page }) => {
    const p = await session(page);
    await onField(page, p.x1, "twice");
    await typeInto(page, p.x1, "33");
    await press(page, "Enter");
    expect((await results(page, "planted-i")).violated).toEqual([expect.stringMatching(X1)]);
  });

  test("(j) two steps at a blur by a click on the canvas", async ({ page }) => {
    const p = await session(page);
    await onField(page, p.x1, "twice");
    await typeInto(page, p.x1, "33");
    await clickCanvas(page);
    expect((await results(page, "planted-j")).violated).toEqual([expect.stringMatching(X1)]);
  });

  test("(j) two steps at a blur by a click into another field", async ({ page }) => {
    const p = await session(page);
    await onField(page, p.x1, "twice");
    await typeInto(page, p.x1, "33");
    await clickInto(page, p.y1);
    const r = await results(page, "planted-j2");
    expect(r.violated).toEqual([expect.stringMatching(X1)]);
  });
});
