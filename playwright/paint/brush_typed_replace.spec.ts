import { expect, test, type Page } from "@playwright/test";

import { docToPage, memoryPickers, nextFrames, openApp, screenPasses } from "./app";
import { boundAt, otherBrushRowAt, typeInto } from "./uxmodel_dom";

// F19: an uncommitted brush field belongs to its document. New or Open drops it, a value typed
// after them goes to the new document, and a commit asked for before them does not run. Not
// recorded: these are regressions, not model sessions. Run `pnpm run build` first

type ReplaceWindow = {
  __release?: () => void;
  __files: Map<string, Blob>;
  showOpenFilePicker: () => Promise<unknown>;
  C: {
    doc: object;
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
    toolstack: { length: number; protect(why: string, run: () => Promise<void>): Promise<void> };
    tools: { activeBrush: number; brushes: { id: number; radius: number; name: string }[] };
    state: { lastRefusal: string };
    canvas: { status?: { refusal: Element } };
    settings: { brushUndo: boolean };
  };
};

/** Each brush's radius and name, the undo stack's length and the unsaved flag. */
const state = (page: Page) =>
  page.evaluate(() => {
    const C = (window as unknown as ReplaceWindow).C;
    return {
      radii : C.tools.brushes.map((b) => b.radius),
      names : C.tools.brushes.map((b) => b.name),
      steps : C.toolstack.length,
      edited: (C.doc as { edited: boolean }).edited,
    };
  });

/**
 * Opens the app, sets the switch, chooses the second brush unless `first` and saves; gives the
 * state then.
 */
async function prepare(page: Page, on: boolean, first = false) {
  await page.addInitScript(memoryPickers);
  await openApp(page);
  if (on) {
    const at = await boundAt(page, "settings.brushUndo");
    await page.mouse.click(at.x, at.y);
    await screenPasses(page);
  }
  if (!first) {
    const row = await otherBrushRowAt(page);
    await page.mouse.click(row.x, row.y);
    await screenPasses(page);
  }
  await page.evaluate(async () => {
    const C = (window as unknown as ReplaceWindow).C;
    await C.api.execTool(C, "app.save()");
  });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as ReplaceWindow).__files.size))
    .toBe(1);
  await screenPasses(page);
  return state(page);
}

/** Types 77 into the active brush's radius and leaves it uncommitted. */
async function type77(page: Page) {
  const id = await page.evaluate(() => (window as unknown as ReplaceWindow).C.tools.activeBrush);
  await typeInto(page, `tools.brushes[${id}].radius`, "77");
}

/** Types `text` into the active brush's name and leaves it uncommitted. */
async function typeName(page: Page, text: string) {
  const id = await page.evaluate(() => (window as unknown as ReplaceWindow).C.tools.activeBrush);
  const box = await boundAt(page, `tools.brushes[${id}].name`);
  await page.mouse.click(box.x, box.y);
  for (const chord of ["Control+a", ...text]) {
    await page.keyboard.press(chord);
    await nextFrames(page);
  }
}

/** Makes the next Open's file read finish only when `__release` is called, as a slow disk would. */
function holdOpenRead(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as {
      __release?: () => void;
      showOpenFilePicker: () => Promise<{ getFile(): Promise<File> }[]>;
    };
    const picker = w.showOpenFilePicker;
    const held = new Promise<void>((resolve) => (w.__release = resolve));
    w.showOpenFilePicker = async () => {
      const [handle] = await picker();
      return [
        {
          ...handle,
          getFile: async () => {
            await held;
            return handle.getFile();
          },
        },
      ];
    };
  });
}

/** Makes the next open dialog answer only when `__release` is called, as a user choosing late. */
function holdOpenDialog(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as ReplaceWindow;
    const picker = w.showOpenFilePicker;
    const held = new Promise<void>((resolve) => (w.__release = resolve));
    w.showOpenFilePicker = async () => {
      await held;
      return picker();
    };
  });
}

/** Runs `toolpath`, then waits until the document has been replaced. */
async function replace(page: Page, run: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as ReplaceWindow & { __old?: object };
    w.__old = w.C.doc;
  });
  await run();
  await page.waitForFunction(() => {
    const w = window as unknown as ReplaceWindow & { __old?: object };
    return w.C.doc !== w.__old;
  });
  await screenPasses(page);
}

for (const on of [false, true]) {
  const position = on ? "on" : "off";

  test(`switch ${position}: a radius typed before an Open whose file comes later reaches neither document`, async ({
    page,
  }) => {
    const saved = await prepare(page, on);
    await holdOpenDialog(page);
    await page.evaluate(() => {
      const C = (window as unknown as ReplaceWindow).C;
      void C.api.execTool(C, "app.open()");
    });
    await type77(page);
    // Enter asks for the commit while the Open still holds the stack
    await page.keyboard.press("Enter");
    await replace(page, () =>
      page.evaluate(() => (window as unknown as ReplaceWindow).__release!())
    );
    await page.keyboard.press("Enter");
    await screenPasses(page);
    expect(await state(page)).toEqual({ ...saved, steps: 0, edited: false });
  });

  test(`switch ${position}: a radius typed and not committed before an Open is dropped`, async ({
    page,
  }) => {
    const saved = await prepare(page, on);
    await type77(page);
    await replace(page, () =>
      page.evaluate(async () => {
        const C = (window as unknown as ReplaceWindow).C;
        await C.api.execTool(C, "app.open()");
      })
    );
    await page.keyboard.press("Enter");
    await screenPasses(page);
    expect(await state(page)).toEqual({ ...saved, steps: 0, edited: false });
  });

  test(`switch ${position}: a radius typed and not committed before New is dropped`, async ({
    page,
  }) => {
    await prepare(page, on);
    await type77(page);
    await replace(page, () =>
      page.evaluate(async () => {
        const C = (window as unknown as ReplaceWindow).C;
        await C.api.execTool(C, "app.new()");
      })
    );
    await page.keyboard.press("Enter");
    await screenPasses(page);
    const fresh = await state(page);
    expect(fresh.radii).not.toContain(77);
    expect(fresh.steps).toBe(0);
    expect(fresh.edited).toBe(false);
  });

  test(`switch ${position}: a radius typed after New, in a field focused before it, is written`, async ({
    page,
  }) => {
    // New chooses the first brush, so only a field of the first keeps the focus through it
    await prepare(page, on, true);
    const id = await page.evaluate(() => (window as unknown as ReplaceWindow).C.tools.activeBrush);
    const path = `tools.brushes[${id}].radius`;
    const box = await boundAt(page, path, "textbox-x");
    await page.mouse.click(box.x, box.y);
    await nextFrames(page);
    await replace(page, () =>
      page.evaluate(async () => {
        const C = (window as unknown as ReplaceWindow).C;
        await C.api.execTool(C, "app.new()");
      })
    );
    for (const chord of ["Control+a", "4", "4", "Enter"]) {
      await page.keyboard.press(chord);
      await nextFrames(page);
    }
    await screenPasses(page);
    const radius = await page.evaluate(() => {
      const { tools } = (window as unknown as ReplaceWindow).C;
      return tools.brushes.find((b) => b.id === tools.activeBrush)?.radius;
    });
    expect(radius).toBe(44);
    expect((await state(page)).steps).toBe(on ? 1 : 0);
  });

  for (const [what, run] of [
    ["New", "app.new()"],
    ["Open", "app.open()"],
  ] as const) {
    test(`switch ${position}: a name typed and not committed before ${what} is dropped`, async ({
      page,
    }) => {
      const saved = await prepare(page, on);
      await typeName(page, "Zed");
      await replace(page, () =>
        page.evaluate(async (run) => {
          const C = (window as unknown as ReplaceWindow).C;
          await C.api.execTool(C, run);
        }, run)
      );
      await page.keyboard.press("Enter");
      await screenPasses(page);
      const after = await state(page);
      expect(after.names).not.toContain("Zed");
      expect(after.steps).toBe(0);
      expect(after.edited).toBe(false);
      if (what === "Open") {
        expect(after).toEqual({ ...saved, steps: 0, edited: false });
      }
    });
  }

  // Open holds no lock while its dialog and its read wait, so a long tool holds it here, as an
  // Open's load lands while a command waits behind that tool
  test(`switch ${position}: a command waiting while an Open loads is refused, and says why`, async ({
    page,
  }) => {
    const saved = await prepare(page, on);
    await holdOpenRead(page);
    await page.evaluate(() => {
      const C = (window as unknown as ReplaceWindow).C;
      void C.api.execTool(C, "app.open()");
    });
    await nextFrames(page);
    await page.evaluate(() => {
      const w = window as unknown as ReplaceWindow & { __letGo?: () => void };
      void w.C.toolstack.protect(
        "a long tool",
        () => new Promise<void>((resolve) => (w.__letGo = resolve))
      );
    });
    const at = await docToPage(page, 300, 200);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.press("Control+Shift+N");
    await replace(page, () =>
      page.evaluate(() => (window as unknown as ReplaceWindow).__release!())
    );
    await page.evaluate(() =>
      (window as unknown as ReplaceWindow & { __letGo: () => void }).__letGo()
    );
    const reason = "The document was replaced before the change could be made.";
    await expect
      .poll(() => page.evaluate(() => (window as unknown as ReplaceWindow).C.state.lastRefusal))
      .toBe(reason);
    await screenPasses(page);
    const shown = await page.evaluate(() => {
      const label = (window as unknown as ReplaceWindow).C.canvas.status?.refusal;
      return label?.shadowRoot?.textContent ?? label?.textContent ?? "";
    });
    expect(shown).toContain(reason);
    expect(await state(page)).toEqual({ ...saved, steps: 0, edited: false });
  });
}
