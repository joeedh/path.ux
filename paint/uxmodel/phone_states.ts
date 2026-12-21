import { Menu } from "path.ux";
import { type AdapterContext, type AppStateDef } from "path.ux/uxadapter";

import { ToolPaths } from "../core/toolpaths";
import { PhoneMainBar } from "../editors/phone/main_bar";
import { PropertiesEditor, type PropertiesTab } from "../editors/properties/properties_editor";
import { BrushTypes, type Brush } from "../model/brush";
import { paintCtx } from "../ops/op_base";

type PhoneContext = AdapterContext & {
  readonly api: {
    execTool(ctx: unknown, path: string): Promise<unknown>;
    setValue(ctx: unknown, path: string, value: unknown): void;
  };
  readonly screen: AdapterContext["screen"] & {
    readonly sareas: Iterable<{ readonly area?: unknown }>;
  };
};

async function run(ctx: PhoneContext, path: string) {
  await ctx.api.execTool(ctx, path);
}

function mainBar(ctx: PhoneContext): PhoneMainBar {
  const bar = [...ctx.screen.sareas]
    .map((sarea) => sarea.area)
    .find((a) => a instanceof PhoneMainBar);
  if (!(bar instanceof PhoneMainBar)) {
    throw new Error("the phone's states need the touch shell");
  }
  return bar;
}

/** The first element under `root`, every widget's shadow tree included, that `selector` matches. */
function find(root: Node, selector: string): HTMLElement | undefined {
  if (root instanceof HTMLElement && root.matches(selector)) {
    return root;
  }
  const shadow = (root as { shadow?: Node }).shadow ?? (root as Partial<Element>).shadowRoot;
  for (const child of [...root.childNodes, ...(shadow?.childNodes ?? [])]) {
    const found = find(child, selector);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Presses the control that `selector` finds in the page, as a tap on it does. */
function press(selector: string) {
  const el = find(document.body, selector);
  if (!el) {
    throw new Error(`the touch shell shows no ${selector}`);
  }
  el.click();
}

/** Closes the menu that a tile of the Layers sheet's bar opened. */
function closeMenu() {
  const menu = find(document.body, "[data-phone-menu]");
  if (!(menu instanceof Menu)) {
    throw new Error("the touch shell shows no menu");
  }
  menu.close();
}

function showSheet(ctx: PhoneContext, tab: PropertiesTab) {
  const { sheets } = mainBar(ctx);
  sheets.show("properties");
  const editor = sheets.area("properties").area;
  if (editor instanceof PropertiesEditor) {
    editor.showTab(tab);
  }
}

function useBrush(ctx: PhoneContext, fits: (brush: Brush) => boolean) {
  const brush = paintCtx(ctx as never).tools.brushes.find(fits);
  if (!brush) {
    throw new Error("the tools hold no such brush");
  }
  ctx.api.setValue(ctx, "tools.activeBrush", brush.id);
}

/**
 * The states the touch shell's controls are read in, in order. Each bar, sheet and popup is open
 * in at least one of them, and each closes before the next opens.
 */
export const phoneStates: readonly AppStateDef<PhoneContext>[] = [
  { name: "paint mode", enter: (ctx) => run(ctx, ToolPaths.MODE_PAINT) },
  { name: "shape mode", enter: (ctx) => run(ctx, ToolPaths.MODE_SHAPE) },
  {
    name : "shape selected",
    enter: async (ctx) => {
      await run(ctx, ToolPaths.LAYER_NEW_VECTOR);
      await run(ctx, "shape.add(x1=20 y1=20 x2=120 y2=90)");
    },
  },
  { name: "shape selected, More open", enter: () => press("[data-tile=More]") },
  {
    name : "shape selected, picker open",
    enter: (ctx) => {
      press("[data-popup-close]");
      mainBar(ctx).picker.open();
    },
  },
  { name: "paint mode, picker open", enter: (ctx) => run(ctx, ToolPaths.MODE_PAINT) },
  {
    name : "paint mode, Properties sheet",
    enter: (ctx) => {
      mainBar(ctx).picker.close();
      showSheet(ctx, "Tool");
    },
  },
  {
    name : "paint mode, Properties sheet, blur brush",
    enter: (ctx) => useBrush(ctx, (brush) => brush.type === BrushTypes.BLUR),
  },
  {
    name : "shape selected, Properties sheet",
    enter: (ctx) => {
      useBrush(ctx, (brush) => brush.type !== BrushTypes.BLUR);
      return run(ctx, ToolPaths.MODE_SHAPE);
    },
  },
  {
    name : "shape mode, Properties sheet",
    enter: (ctx) => run(ctx, ToolPaths.SHAPE_SELECT_NONE),
  },
  {
    name : "shape mode, Properties sheet, Document tab",
    enter: (ctx) => showSheet(ctx, "Document"),
  },
  { name: "shape mode, Layers sheet", enter: (ctx) => mainBar(ctx).sheets.show("layers") },
  { name: "shape mode, Layers sheet, Add open", enter: () => press("[data-layer-tile=Add]") },
  {
    name : "shape mode, Layers sheet, More open",
    enter: () => {
      closeMenu();
      press("[data-layer-tile=More]");
    },
  },
  {
    name : "shape mode, Layers sheet closed",
    enter: (ctx) => {
      closeMenu();
      mainBar(ctx).sheets.hide();
    },
  },
  { name: "shape mode, Commands open", enter: () => press("[data-commands-button]") },
  {
    name : "shape mode, question before New",
    enter: async (ctx) => {
      press("[data-popup-close]");
      await run(ctx, ToolPaths.NEW);
    },
  },
  {
    name : "shape mode, everything closed again",
    enter: (ctx) => run(ctx, "paint.keep_unsaved()"),
  },
];

/** Pairs of the states above: one before something opened, and one after everything closed. */
export const phoneClosings: readonly (readonly [string, string])[] = [
  ["shape mode", "shape mode, Layers sheet closed"],
  ["shape mode", "shape mode, everything closed again"],
];
