import { expect, type Page } from "@playwright/test";

import { nextFrames, screenPasses } from "./app";

// What the paint app shows, read from the page with no help from the adapter, for
// uxmodel_schema.spec.ts to hold the adapter's model against

/** The toolpaths of the rows of every open menu, read from each row's meta tag. */
export function openRows(page: Page) {
  return page.evaluate(() => {
    const rows: string[] = [];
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
              rows.push(tool.toolPath.split("|")[0].split("::")[0].trim());
            }
          }
        }
      }
    };
    visit(document);
    return rows;
  });
}

/** Opens each menu of the menu bar and reads its rows, by menu title. */
export async function openEachMenu(page: Page) {
  const rows: Record<string, string[]> = {};
  for (const name of ["File", "Edit", "Select", "Layer", "View", "Help"]) {
    await page.locator(`dropbox-x[name="${name}"]`).click();
    await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
    rows[name] = await openRows(page);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await openRows(page)).length).toBe(0);
  }
  return rows;
}

/**
 * Every custom element tag the page may hold, sorted by what a person can do with it. A control
 * is counted and not entered; a container is entered; a display shows text and takes no input;
 * a surface is not entered, since its presses are raw handlers the adapter covers otherwise. A
 * tag in none of these fails the count, so a new control type cannot go unnoticed.
 */
export const TAGS: Record<
  "control" | "container" | "display" | "surface",
  Record<string, string>
> = {
  control: {
    "button-x"             : "a press runs a tool",
    "iconbutton-x"         : "a press runs a tool",
    "check-x"              : "a bound toggle",
    "iconcheck-x"          : "a bound toggle, or a panel's open toggle",
    "textbox-x"            : "a bound text field",
    "dropbox-x"            : "a bound enum, or a menu of the menu bar",
    "numslider-x"          : "a bound number",
    "numslider-textbox-x"  : "a bound number",
    "numslider-simple-x"   : "a bound number",
    "listbox-x"            : "a bound list",
    "color-picker-button-x": "a bound color",
    "curve-widget-x"       : "a bound curve",
    "tab-item-x"           : "a tab of an area docker or of a tab container",
    "screenborder-x"       : "a border between areas, dragged or double-clicked",
  },
  container: {
    "simple-screen-x"          : "the screen",
    "screenarea-x"             : "an area of the screen",
    "paint-canvas-editor-x"    : "an editor",
    "paint-properties-editor-x": "an editor",
    "paint-layers-editor-x"    : "an editor",
    "simple-menu-editor-x"     : "the menu bar editor",
    "container-x"              : "layout",
    "colframe-x"               : "layout",
    "rowframe-x"               : "layout",
    "area-docker-x"            : "holds an area's tab bar",
    "tabcontainer-x"           : "holds tabs and pages",
    "tabbar-x"                 : "holds tabs",
    "tab-item-container-x"     : "a page of a tab container",
    "noteframe-x"              : "holds status notes",
    "widget-with-label-x"      : "a label beside a control",
    "panelframe-x"             : "a panel, whose header has an open toggle",
    "panel-contents-x"         : "a panel's contents",
  },
  display: {
    "label-x": "shows text",
  },
  surface: {
    "paint-canvas-view-x": "the canvas, whose presses start gestures (sorted as gesture tools)",
    "paint-layer-list-x" : "the Layers list, whose rows are families and undescribed controls",
  },
};

/**
 * The drawn controls of each scope, counted as `<scope> <tag>`, and any tag `TAGS` does not
 * sort. An element outside every area is in the scope `screen`. The menu bar is left out; its
 * menus are compared row by row.
 */
export function drawnControls(page: Page) {
  return page.evaluate((tags) => {
    type Area = Element & { _area_id?: number; constructor: { define?(): { areaname: string } } };
    const counts: Record<string, number> = {};
    const unknown = new Set<string>();
    const visit = (el: Element, scope: string) => {
      const tag = el.tagName.toLowerCase();
      const area = el as Area;
      const here =
        area._area_id !== undefined && area.constructor.define
          ? area.constructor.define().areaname
          : scope;
      if (tag.includes("-")) {
        if (tag in tags.control) {
          if (here !== "menu" && el.checkVisibility()) {
            counts[`${here} ${tag}`] = (counts[`${here} ${tag}`] ?? 0) + 1;
          }
          return;
        }
        if (tag in tags.surface) {
          return;
        }
        if (!(tag in tags.container) && !(tag in tags.display)) {
          unknown.add(tag);
        }
      }
      for (const child of Array.from(el.children)) {
        visit(child, here);
      }
      for (const child of Array.from(el.shadowRoot?.children ?? [])) {
        visit(child, here);
      }
    };
    visit(document.body, "screen");
    return { counts, unknown: [...unknown].sort() };
  }, TAGS);
}

/**
 * The drawn controls once the editors have caught up with a change: counted after each whole
 * screen update pass begun since, until a pass changes nothing. Two reads a fixed time apart
 * are not enough, since both can come before the pass that rebuilds an editor.
 */
export async function settledControls(page: Page) {
  const text = (counts: Record<string, number>) => JSON.stringify(Object.entries(counts).sort());
  let last = "";
  for (let pass = 0; pass < 10; pass++) {
    await screenPasses(page, 1);
    const found = await drawnControls(page);
    const now = text(found.counts);
    if (now === last) {
      return found;
    }
    last = now;
  }
  throw new Error("the drawn controls changed on each of 10 update passes");
}

/** The value of each datapath as JSON, a list as the keys of its members in order. */
export function termValues(page: Page, paths: readonly string[]) {
  return page.evaluate((paths) => {
    type DataList = {
      getIter(api: unknown, owner: unknown): Iterable<unknown>;
      getKey(api: unknown, owner: unknown, item: unknown): unknown;
    };
    type Api = {
      getValue(ctx: unknown, path: string): unknown;
      resolvePath(
        ctx: unknown,
        path: string
      ): { dpath: { type: number; data: unknown }; value: unknown };
    };
    const C = (window as unknown as { C: { api: Api } }).C;
    const out: Record<string, string> = {};
    for (const path of paths) {
      try {
        const found = C.api.resolvePath(C, path);
        // 3 is DataTypes.ARRAY, a list whose getValue answers the list's owner
        const plain =
          found?.dpath.type === 3
            ? Array.from((found.dpath.data as DataList).getIter(C.api, found.value), (item) =>
                (found.dpath.data as DataList).getKey(C.api, found.value, item)
              )
            : C.api.getValue(C, path);
        out[path] = JSON.stringify(plain);
      } catch (error) {
        out[path] = `throws ${String(error)}`;
      }
    }
    return out;
  }, paths);
}

type Point = { x: number; y: number };

/** Polls a point finder in the page until it finds one. */
async function pointOf(find: () => Promise<Point | undefined>, message: string): Promise<Point> {
  let at: Point | undefined;
  await expect.poll(async () => (at = await find()) !== undefined, { message }).toBe(true);
  return at!;
}

/**
 * Where the drawn element bound to `datapath` is: the outermost one, or the one with the tag
 * `part`, since a widget's parts carry its datapath too.
 */
export function boundAt(page: Page, datapath: string, part?: string): Promise<Point> {
  const find = () =>
    page.evaluate(
      ({ datapath, part }) => {
        const all = (root: ParentNode): Element[] =>
          Array.from(root.querySelectorAll("*")).flatMap((el) => [
            el,
            ...(el.shadowRoot ? all(el.shadowRoot) : []),
          ]);
        const target = all(document).find(
          (el) =>
            el.getAttribute("datapath") === datapath &&
            (part === undefined || el.tagName.toLowerCase() === part) &&
            el.checkVisibility()
        );
        // an editor clips what is below its fold, where a press would land on the next one
        target?.scrollIntoView({ block: "center" });
        const rect = target?.getBoundingClientRect();
        return rect && rect.width > 0
          ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          : undefined;
      },
      { datapath, part }
    );
  return pointOf(find, `a drawn ${part ?? "control"} bound to ${datapath}`);
}

/** The datapath of the active brush's field `field`, which the panel binds by the brush's id. */
export async function brushField(page: Page, field: string): Promise<string> {
  const id = await page.evaluate(
    () => (window as unknown as { C: { tools: { activeBrush: number } } }).C.tools.activeBrush
  );
  return `tools.brushes[${id}].${field}`;
}

/** The centre of the active brush's drawn field `field`, as `boundAt` finds it. */
export async function brushFieldAt(page: Page, field: string, part?: string): Promise<Point> {
  return boundAt(page, await brushField(page, field), part);
}

/** Where the brush list's row that is not active is drawn. */
export function otherBrushRowAt(page: Page): Promise<Point> {
  const find = () =>
    page.evaluate(() => {
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const list = all(document).find(
        (el) => el.tagName === "LISTBOX-X" && el.getAttribute("datapath") === "tools.brushes"
      ) as (Element & { items: Element[]; active?: Element }) | undefined;
      const item = list?.items.find((entry) => entry !== list.active);
      const rect = item?.isConnected ? item.getBoundingClientRect() : undefined;
      return rect && rect.width > 0
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : undefined;
    });
  return pointOf(find, "a brush row that is not active");
}

/** Where the row of an open menu whose text is `text`, ignoring case, is drawn. */
export function menuRowAt(page: Page, text: string): Promise<Point> {
  const find = () =>
    page.evaluate((text) => {
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      const row = all(document).find(
        (el) =>
          el instanceof HTMLLIElement &&
          el.checkVisibility() &&
          el.textContent?.trim().toLowerCase() === text.toLowerCase()
      );
      const rect = row?.getBoundingClientRect();
      return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }, text);
  return pointOf(find, `a menu row ${text}`);
}

/**
 * Lists the path each control of an editor in the document is bound to, as `<scope> <path>`:
 * `shown` holds the drawn ones, `hidden` the ones built and not drawn anywhere. The path of a
 * bound widget is its datapath, with a member's index written `[n]`. The path of a tool button
 * is the toolpath in its meta tag. A control with neither is not listed; a panel's open toggle
 * is one. A page of a tab container that is not open is outside the document, so it is not read.
 */
export function drawnPaths(page: Page) {
  return page.evaluate((tags) => {
    type Area = Element & { _area_id?: number; constructor: { define?(): { areaname: string } } };
    const out = new Set<string>();
    const built = new Set<string>();
    const toolOf = (el: Element) => {
      const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
      const metas = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
      for (const tag of metas?.values() ?? []) {
        // the full path keeps a command's arguments, such as shape.order(dir=1)
        for (const tool of (tag as { tools?: { toolPath?: string; fullPath?: string }[] }).tools ??
          []) {
          const written = tool.fullPath ?? tool.toolPath;
          if (written) {
            return written.split("|")[0].split("::")[0].trim();
          }
        }
      }
      return undefined;
    };
    const visit = (el: Element, scope: string) => {
      const tag = el.tagName.toLowerCase();
      const area = el as Area;
      const here =
        area._area_id !== undefined && area.constructor.define
          ? area.constructor.define().areaname
          : scope;
      if (tag in tags.control) {
        const datapath = el.getAttribute("datapath");
        const bound = datapath?.replace(/\[[^\]]*\](?=.)/g, "[n]") ?? toolOf(el);
        if (here !== "menu" && here !== "screen" && bound) {
          (el.checkVisibility() ? out : built).add(`${here} ${bound}`);
        }
        return;
      }
      for (const child of Array.from(el.children)) {
        visit(child, here);
      }
      for (const child of Array.from(el.shadowRoot?.children ?? [])) {
        visit(child, here);
      }
    };
    visit(document.body, "screen");
    return { shown: [...out].sort(), hidden: [...built].filter((p) => !out.has(p)).sort() };
  }, TAGS);
}

/** Clicks into the field bound to `path` and types `text`, one key a frame. */
export async function typeInto(page: Page, path: string, text: string) {
  const box = await boundAt(page, path, "textbox-x");
  await page.mouse.click(box.x, box.y);
  for (const chord of ["Control+a", ...text]) {
    await page.keyboard.press(chord);
    await nextFrames(page);
  }
}
