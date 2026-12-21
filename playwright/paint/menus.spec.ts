import { type Page } from "@playwright/test";

import { docToPage, expect, openApp, test } from "./app";

// Every row of the main menu whose command a live keymap binds shows that key. Each menu is
// opened in paint mode and again in shape mode, whose keymaps differ. Run `pnpm run build` first

type KeyMapLike = { action: unknown; buildString(): string }[];
type MenuWindow = {
  C: {
    tools: { mode: number };
    screen: {
      keymap: KeyMapLike;
      sareas: { area?: { getKeyMaps(): KeyMapLike[] } }[];
    };
  };
};

type Row = { toolpath: string; label: string; hotkey: string | undefined };

/** Every toolpath a live keymap binds, with the key each one is bound to. */
function boundKeys(page: Page) {
  return page.evaluate(() => {
    const screen = (window as unknown as MenuWindow).C.screen;
    const keymaps = [screen.keymap];
    for (const sarea of screen.sareas) {
      keymaps.push(...(sarea.area?.getKeyMaps() ?? []));
    }

    const bound: Record<string, string> = {};
    for (const keymap of keymaps) {
      for (const hk of keymap ?? []) {
        if (typeof hk.action === "string") {
          bound[hk.action.trim()] ??= hk.buildString();
        }
      }
    }
    return bound;
  });
}

/** The rows of every open menu: each one's toolpath, read from its meta tag, and its key. */
function openRows(page: Page) {
  return page.evaluate(() => {
    const rows: Row[] = [];
    const visit = (root: Document | ShadowRoot) => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
        const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
        const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
        if (!(el instanceof HTMLLIElement) || !tags) {
          continue;
        }
        for (const tag of tags.values()) {
          for (const tool of (tag as { tools?: { toolPath?: string }[] }).tools ?? []) {
            if (tool.toolPath) {
              rows.push({
                toolpath: tool.toolPath,
                label   : (el.textContent ?? "").trim(),
                hotkey  : (el as unknown as { hotkey?: string }).hotkey || undefined,
              });
            }
          }
        }
      }
    };
    visit(document);
    return rows;
  });
}

/** The menus of the menu bar, by name, found inside the menu bar's area. */
function menuNames(page: Page) {
  return page.evaluate(() => {
    type Area = Element & { constructor: { define(): { areaname: string } } };
    const sareas = (window as unknown as { C: { screen: { sareas: { area?: Area }[] } } }).C.screen
      .sareas;
    const bar = sareas.map((s) => s.area).find((a) => a?.constructor.define().areaname === "menu")!;

    const names: string[] = [];
    const visit = (root: Element | ShadowRoot) => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (el.tagName === "DROPBOX-X" && el.getAttribute("name")) {
          names.push(el.getAttribute("name")!);
        }
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
      }
    };
    visit(bar.shadowRoot ?? bar);
    return names;
  });
}

for (const mode of ["paint", "shape"] as const) {
  test(`in ${mode} mode every menu row whose command has a key shows it`, async ({ page }) => {
    await openApp(page);
    if (mode === "shape") {
      const center = await docToPage(page, 512, 384);
      await page.mouse.move(center.x, center.y);
      await page.keyboard.press("v");
      await expect
        .poll(() => page.evaluate(() => (window as unknown as MenuWindow).C.tools.mode))
        .toBe(1);
    }

    const bound = await boundKeys(page);
    const names = await menuNames(page);
    expect(names).toEqual(["File", "Edit", "Select", "Layer", "View", "Help"]);

    const missing: string[] = [];
    let checked = 0;
    for (const name of names) {
      await page.locator(`dropbox-x[name="${name}"]`).click();
      await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);

      for (const row of await openRows(page)) {
        const key = bound[row.toolpath];
        if (key === undefined) {
          continue;
        }
        checked++;
        // the app writes some rows' text itself (menu.ts), as "Ctrl+Shift+S" and "1"
        const plain = (text: string | undefined) =>
          text?.replace(/\s*\+\s*/g, "+").replace(/^Key(\d)$/, "$1");
        if (plain(row.hotkey) !== plain(key)) {
          missing.push(
            `${name} > ${row.label} (${row.toolpath}): shows ${row.hotkey}, bound ${key}`
          );
        }
      }

      await page.keyboard.press("Escape");
      await expect.poll(async () => (await openRows(page)).length).toBe(0);
    }

    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(5);
  });
}
