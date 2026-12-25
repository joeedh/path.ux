import { parsePathOverrides } from "../path-controller/controller/path_overrides";
import { ToolOp, UndoFlags } from "../path-controller/toolsys/toolop";
import { type CommandFacts } from "./types";

/** What the adapter needs of a data API to look tools up: its merged toolpath table. */
export interface ToolTable {
  readonly toolPaths: ReadonlyMap<string, { readonly cls: typeof ToolOp }>;
}

/**
 * The command id of a toolpath as an app wrote it: the path with its arguments, without the
 * `|Label` and `::Hotkey` suffixes a menu row or a button may carry.
 */
export function commandId(written: string): string {
  return parsePathOverrides(written).path;
}

/** The tool class's toolpath that a command id names, without its arguments. */
export function classPathOf(id: string): string {
  const open = id.indexOf("(");
  return (open < 0 ? id : id.slice(0, open)).trim();
}

function isAsync(fn: unknown): boolean {
  return typeof fn === "function" && fn.constructor.name === "AsyncFunction";
}

/** Reads what the registry holds about a command: its name, and whether it is modal or undoable. */
export function commandFacts(table: ToolTable, id: string): CommandFacts {
  const classPath = classPathOf(id);
  const cls = table.toolPaths.get(classPath)?.cls;
  if (cls === undefined) {
    return { id, classPath, registered: false };
  }
  const def = cls._getFinalToolDef();
  const exec: unknown = cls.prototype.exec;
  return {
    id,
    classPath,
    registered: true,
    name      : def.uiname ?? classPath,
    modal     : def.is_modal === true || def.modal !== undefined,
    undoable  : ((def.undoflag ?? 0) & UndoFlags.NO_UNDO) === 0,
    hasCanRun : cls.canRun !== ToolOp.canRun,
    inputs    : Object.keys(def.inputs ?? {}).sort(),
    ...(isAsync(exec) ? { asynchronous: true } : {}),
  };
}

/** The class path of every tool the api's registries hold. A macro key is left out. */
export function registeredTools(table: ToolTable): string[] {
  return [...table.toolPaths.keys()].filter((path) => !path.startsWith("macro.")).sort();
}
