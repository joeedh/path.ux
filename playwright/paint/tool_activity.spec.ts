import { type Page } from "@playwright/test";

import { docToPage, expect, nextFrames, test } from "./app";
import { openReader } from "./uxmodel_states";

// The library's tool events in the running app: each route names itself, and each input
// settles. Run `pnpm run build` first

type Event = {
  phase: string;
  id: number;
  call: string;
  toolpath?: string;
  command?: string;
  modal: boolean;
  route: { kind: string; detail?: string };
  ended?: string;
  reason?: string;
};
type ActivityWindow = {
  toolActivity: {
    start(): void;
    events(): Event[];
    whenSettled(timeout?: number): Promise<boolean>;
  };
};

async function start(page: Page) {
  await page.evaluate(() => (window as unknown as ActivityWindow).toolActivity.start());
}

async function settledEvents(page: Page) {
  const settled = await page.evaluate(() =>
    (window as unknown as ActivityWindow).toolActivity.whenSettled(5000)
  );
  expect(settled).toBe(true);
  return page.evaluate(() => (window as unknown as ActivityWindow).toolActivity.events());
}

/**
 * Clicks the centre of the first shown element whose meta tag names `toolpath`: a menu row
 * (an `LI`) or a button (anything else). Waits until a button is enabled, as a user would.
 */
async function clickTool(page: Page, toolpath: string, kind: "row" | "button") {
  // a tool button asks its command's canRun at the screen's next update pass, up to 150 ms after
  // the stack moved, and settling does not wait for that pass (J84)
  await expect
    .poll(() => findTool(page, toolpath, kind), { message: `an enabled ${kind} for ${toolpath}` })
    .toMatchObject({ disabled: false });
  const box = await findTool(page, toolpath, kind);
  expect(box, `a shown ${kind} for ${toolpath}`).toBeDefined();
  await page.mouse.click(box!.x, box!.y);
}

/** The centre of the element `clickTool` clicks, and whether it is disabled. */
function findTool(page: Page, toolpath: string, kind: "row" | "button") {
  return page.evaluate(
    ([path, want]) => {
      const visit = (root: Document | ShadowRoot): Element | undefined => {
        for (const el of Array.from(root.querySelectorAll("*"))) {
          const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
          const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
          const tools = [...(tags?.values() ?? [])].flatMap(
            (t) => (t as { tools?: { toolPath?: string }[] }).tools ?? []
          );
          if (
            (el.tagName === "LI") === (want === "row") &&
            el.checkVisibility() &&
            tools.some((t) => t.toolPath === path)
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
      const el = visit(document);
      const rect = el?.getBoundingClientRect();
      return (
        rect && {
          x       : rect.x + rect.width / 2,
          y       : rect.y + rect.height / 2,
          disabled: (el as { disabled?: boolean }).disabled === true,
        }
      );
    },
    [toolpath, kind] as const
  );
}

test("each route names itself, and each input settles", async ({ page }) => {
  await openReader(page);
  await start(page);

  // a hotkey: Ctrl+Shift+N adds a raster layer
  const center = await docToPage(page, 512, 384);
  await page.mouse.move(center.x, center.y);
  await page.keyboard.press("Control+Shift+N");
  let events = await settledEvents(page);
  expect(events.map((e) => [e.phase, e.command, e.route.kind, e.ended])).toEqual([
    ["start", "layer.add(type='RASTER')", "hotkey", undefined],
    ["end", "layer.add(type='RASTER')", "hotkey", "ran"],
  ]);
  expect(events[0].route.detail).toMatch(/N$/);

  // a menu row: Edit > Undo runs app.undo, which queues an undo of its own
  await start(page);
  await page.locator('dropbox-x[name="Edit"]').click();
  await nextFrames(page);
  await clickTool(page, "app.undo()", "row");
  events = await settledEvents(page);
  expect(events.map((e) => [e.phase, e.call, e.command ?? e.toolpath, e.route.kind])).toEqual([
    ["start", "exec", "app.undo()", "menu"],
    ["start", "undo", undefined, "code"],
    ["end", "exec", "app.undo()", "menu"],
    ["end", "undo", "layer.add", "code"],
  ]);

  // a button: the canvas header's redo, whose meta tag names its toolpath without arguments
  await start(page);
  await clickTool(page, "app.redo", "button");
  events = await settledEvents(page);
  expect(events[0]).toMatchObject({
    phase  : "start",
    command: "app.redo()",
    route  : { kind: "button" },
  });
  expect(events.filter((e) => e.phase === "end").map((e) => e.ended)).toEqual(["ran", "ran"]);

  // a press on the canvas: a stroke is a modal tool, open until the release
  await start(page);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 30, center.y + 10, { steps: 3 });
  const open = await page.evaluate(() =>
    (window as unknown as ActivityWindow).toolActivity.events()
  );
  expect(open.map((e) => [e.phase, e.toolpath, e.modal])).toEqual([
    ["start", "paint.stroke", true],
  ]);
  await page.mouse.up();
  events = await settledEvents(page);
  expect(events.map((e) => [e.phase, e.toolpath, e.ended])).toEqual([
    ["start", "paint.stroke", undefined],
    ["end", "paint.stroke", "ran"],
  ]);
});
