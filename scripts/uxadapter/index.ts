// The adapter that reads a running path.ux app into the UX model language. Reached as
// "path.ux/uxadapter"; the pathux barrel does not export it

export { readApp, PATHUX_DISPATCH } from "./read_app";
export type { AdapterContext } from "./editors";
export type { AdapterOutput, AppStateDef, ReadOptions } from "./read_app";
export { buildModel } from "./build";
// what every app on path.ux would otherwise repeat about the library's tools and the toolstack
export {
  LIBRARY_EXCLUDED_TERMS,
  libraryAvailability,
  libraryFinishesLater,
  libraryToolSorts,
} from "./library_declarations";
export { readLive, readSnapshot } from "./snapshot";
export { installReader } from "./reader";
export type { ReaderOptions } from "./reader";
export { wranglerState } from "./area_context";
export type { DrawnControl, LiveRead, SnapshotOptions, SnapshotRead } from "./snapshot";
export { measuredSizes } from "./sizes";
export { Recorder, RECORDER_TIMEOUT, notifiedTerms } from "./recorder";
export type { ClosedBy, InputNote, RecorderOptions, ToolNote } from "./recorder";
export { InUseTracker } from "./in_use";
export { noteHeld, noteOwner, noteStep } from "./notes";
export { traceToJSON } from "../uxmodel/json_trace";
export type { TraceJSON } from "../uxmodel/json_trace";
export type { MeasuredSizes, MeasuredState } from "./sizes";
// the reader a page needs to take a snapshot against a schema it was handed
export { schemaFromJSON } from "../uxmodel/json";
export type { SchemaJSON, SnapshotJSON } from "../uxmodel/json";
export type { AppRead, ControlText, SideTables, WriteMode } from "./build";
export type * from "./types";
export type { Pred, Term } from "../uxmodel/predicate";
// the library's protocols a caller claims
export { Mode, Selection } from "../uxmodel/library";
// for an app that writes its machines' guards in declarations
export type { MachineStep, TransitionDef } from "../uxmodel/machine";
export { and, not, or } from "../uxmodel/predicate";
// the toolstack's activity record, which a page watches while a test drives the app
export { onToolEvent, setActivityTracking } from "../path-controller/toolsys/activity";
export type { ToolEvent } from "../path-controller/toolsys/activity";
// what a canRun reads, which the data API cannot see
export { ReadRecorder, canRunReads } from "../path-controller/toolsys/read_recorder";
export type { CanRunReads, ReadRecord } from "../path-controller/toolsys/read_recorder";
