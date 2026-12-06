// The adapter that reads a running path.ux app into the UX model language. Reached as
// "path.ux/uxadapter"; the pathux barrel does not export it

export { readApp, PATHUX_DISPATCH } from "./read_app";
export type { AdapterContext, AdapterOutput, AppStateDef, ReadOptions } from "./read_app";
export { buildModel } from "./build";
export { readSnapshot } from "./snapshot";
export type { SnapshotOptions, SnapshotRead } from "./snapshot";
export { measuredSizes } from "./sizes";
export type { MeasuredSizes, MeasuredState } from "./sizes";
// the reader a page needs to take a snapshot against a schema it was handed
export { schemaFromJSON } from "../uxmodel/json";
export type { SchemaJSON, SnapshotJSON } from "../uxmodel/json";
export type { AppRead, ControlText, SideTables, WriteMode } from "./build";
export type * from "./types";
export type { Pred, Term } from "../uxmodel/predicate";
// the library's protocols a caller claims
export { Mode, Selection } from "../uxmodel/library";
