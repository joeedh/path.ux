import type { DataAPI, DataStruct } from "path.ux";

/**
 * The app's context class. The simple framework wraps it and adds `screen`, `api`,
 * `toolstack`, `state` and the message functions.
 */
export class PaintContext {
  static defineAPI(_api: DataAPI, st: DataStruct): DataStruct {
    return st;
  }
}
