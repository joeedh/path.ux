import * as util from "../path-controller/util/util";
import { toolopRefusal } from "../path-controller/toolsys/toolop";
import { parsePathOverrides } from "../path-controller/controller/path_overrides";
import type { IToolOpConstructor, Refusal, ToolOp } from "../path-controller/toolsys/toolop";
import type { IContextBase } from "../core/context_base";

// How a toolpath row of a menu template reads. createMenu, the command sheet and the UX model's
// adapter all read rows here, so they agree on a row's name and hotkey text. The barrel takes
// readTemplateRow alone

/** What a toolpath row says: its toolpath without suffixes, and the texts it shows. */
export interface RowText {
  toolpath: string;
  label: string | undefined;
  hotkey: string | undefined;
}

/** Reads the suffixes of `item`, and asks `lookup` for a text the row does not write itself. */
export function readRowText(
  item: string,
  lookup: {
    name(toolpath: string): string | undefined;
    hotkey?(toolpath: string): string | undefined;
  }
): RowText {
  // the api's own parser, so a row reads its suffixes as getToolDef would
  const parts = parsePathOverrides(item);
  return {
    toolpath: parts.path,
    label   : parts.uiname ?? lookup.name(parts.path),
    hotkey  : parts.hotkey ?? lookup.hotkey?.(parts.path),
  };
}

/** The parts of a `tooldef()` a row reads. */
interface RowToolDef {
  uiname: string;
  description?: string;
  hotkey?: string;
  icon?: number;
  toolpath?: string;
}

/** A toolpath row read against a context's tools. */
export interface TemplateRow extends RowText {
  label: string;
  /** The definition of the tool the row runs. */
  def: RowToolDef;
}

// the tool's own hotkey text, else the key a keymap binds the toolpath to
function menuHotkey<CTX extends IContextBase>(ctx: CTX, toolpath: string, def: RowToolDef) {
  if (def.hotkey) {
    return def.hotkey;
  }
  try {
    return ctx.api.getToolPathHotkey(ctx, toolpath) as string | undefined;
  } catch (error: unknown) {
    util.print_stack(error as Error);
    console.warn("error getting hotkey for tool " + toolpath);
    return undefined;
  }
}

/**
 * Reads the toolpath row `item` of a menu template, such as `"app.save()|Save::Ctrl+S"`. A name
 * or hotkey text the row writes wins over the tool's. `hotkeyLookup` answers for a row that writes
 * no hotkey, and by default does what `createMenu` does. Throws for a toolpath no tool answers to.
 */
export function readTemplateRow<CTX extends IContextBase>(
  ctx: CTX,
  item: string,
  hotkeyLookup: (ctx: CTX, toolpath: string, def: RowToolDef) => string | undefined = menuHotkey
): TemplateRow {
  const def = ctx.api.getToolDef(parsePathOverrides(item).path) as RowToolDef;
  const text = readRowText(item, {
    name  : () => def.uiname,
    hotkey: (toolpath) => hotkeyLookup(ctx, toolpath, def),
  });
  return { ...text, label: text.label ?? "", def };
}

/**
 * The refusal for a toolpath row, or undefined when it may run. The instance is built because
 * `canRun` is handed one — several ops answer permissively without it — and an `invoke` override
 * that throws leaves the row enabled rather than killing the menu.
 */
export function toolpathRefusal<CTX extends IContextBase>(
  ctx: CTX,
  toolpath: string
): Refusal | undefined | Promise<Refusal | undefined> {
  let cls: IToolOpConstructor;
  let toolop: ToolOp | undefined;

  try {
    cls = ctx.api.parseToolPath(toolpath) as unknown as IToolOpConstructor;
    if (!cls) {
      return undefined;
    }
    toolop = ctx.api.createTool(ctx, toolpath) as unknown as ToolOp;
  } catch (error: unknown) {
    util.print_stack(error as Error);
    console.warn("could not build " + toolpath + " to ask whether it can run");
    return undefined;
  }

  return toolopRefusal(ctx as never, cls, toolop as never);
}
