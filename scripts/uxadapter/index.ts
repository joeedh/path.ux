// The adapter that reads a running path.ux app into the UX model language. Reached as
// "path.ux/uxadapter"; the pathux barrel does not export it

export { readApp, PATHUX_DISPATCH } from "./read_app";
export type { AdapterContext, AdapterOutput, AppStateDef, ReadOptions } from "./read_app";
export { buildModel } from "./build";
export type { AppRead, ControlText, SideTables, WriteMode } from "./build";
export type * from "./types";
// the predicate builders a caller writes conditions and invariants with
export { and, eq, isEmpty, memberOf, nonEmpty, not, oneOf, or, within } from "../uxmodel/predicate";
export type { Pred, Term } from "../uxmodel/predicate";
