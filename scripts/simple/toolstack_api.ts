import type { DataAPI, DataStruct } from "../path-controller/controller/controller";
import { ToolStack } from "../path-controller/toolsys/toolstack";
import { canRedo, canUndo } from "./app_ops";

/**
 * Maps the context's toolstack as the struct `toolstack`, with the terms the library's own
 * `app.undo` and `app.redo` read: `cur`, `length`, `canUndo` and `canRedo`. `extra` adds an app's
 * own members, such as a count of the steps its memory limit dropped; they follow `length`. Call
 * it from the context's `defineAPI`.
 */
export function mapToolstack(
  api: DataAPI,
  st: DataStruct,
  extra?: (toolstack: DataStruct) => void
): DataStruct {
  // cur is the index of the last step done, and -1 when there is none
  const toolstack = api.mapStruct(ToolStack, true);
  toolstack.int("cur", "cur", "Undo Position").readOnly().noUndo();
  toolstack.int("length", "length", "Undo Steps").readOnly().noUndo();
  extra?.(toolstack);
  toolstack
    .bool("", "canUndo", "Can Undo")
    .customGet<ToolStack>(function () {
      return canUndo(this.dataref);
    })
    .readOnly()
    .noUndo();
  toolstack
    .bool("", "canRedo", "Can Redo")
    .customGet<ToolStack>(function () {
      return canRedo(this.dataref);
    })
    .readOnly()
    .noUndo();
  st.struct("toolstack", "toolstack", "Undo History", toolstack);
  return toolstack;
}
