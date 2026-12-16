// the tool-activity readers, exposed by the barrel as `toolActivity`; the writers stay private
// to the toolstack (documentation/toolsystem.md § Watching the tool system)
// nothing re-exports this module with `export *`, so its names stay under the namespace
export {
  setActivityTracking,
  onToolEvent,
  openTools,
  pendingCanRun,
  pendingPathWork,
  settleState,
  isSettled,
  whenSettled,
  onPathNotify,
} from "../path-controller/toolsys/activity";
export type {
  ToolEvent,
  ToolListener,
  OpenTool,
  PathWork,
  SettleState,
  NotifyListener,
  ToolCall,
  ToolRouteKind,
  ToolRoute,
  ToolEnding,
  ToolStage,
} from "../path-controller/toolsys/activity";
