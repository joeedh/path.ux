// The UX model checker's public entry, imported as `path.ux/uxmodel`. Each name is listed, so that
// a file under scripts/uxmodel/ becomes public only by being named here; the pathux barrel does not
// reach this entry. documentation/uxmodel/index.md describes the model

export { check, reportText, rulesFor, type RuleSet } from "./check";
export {
  commandWritesId,
  exclusiveGestureId,
  handlerClaimsOf,
  profileId,
  type Finding,
} from "./check_frame";
export { modelTerms } from "./check_terms";
export { rulesText, schemaText } from "./emit";
export {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  type SchemaCode,
  type SchemaJSON,
} from "./json";
export { traceFromJSON, type TraceJSON, type TraceStateJSON } from "./json_trace";
export {
  DeclaredWrites,
  QuietPressTrace,
  QuietRefusal,
  RestoringRows,
  Selection,
  slotRestored,
  TOUCH,
} from "./library";
export { DESKTOP, transitionText, type Profile } from "./machine";
export { houseRules } from "./mockapps/house_rules";
export {
  boundKeysHeld,
  distinctNames,
  hotkeyText,
  houseReviewRules,
  quietPress,
  refusalClears,
  refusalText,
  removalsUndoable,
  termOf,
  tooltipNamesHotkey,
  type ControlTextLike,
  type ControlTexts,
  type HouseReviewOptions,
  type QuietPressOption,
  type RefusalOption,
  type RuleIdOption,
} from "./review_rules";
export { defineUxRules, ruleSetOf, type RuleSide, type UxRules } from "./rule_set";
export {
  implId,
  Model,
  nodeId,
  scope,
  type CustomResult,
  type Rule,
  type Snapshot,
  type Waiver,
} from "./model";
export {
  always,
  and,
  atLeast,
  contains,
  eq,
  evalPred,
  fact,
  is,
  isEmpty,
  memberOf,
  never,
  nonEmpty,
  not,
  oneOf,
  or,
  predText,
  state,
  termsOf,
  within,
  type Pred,
  type Term,
} from "./predicate";
export {
  bool,
  enumOf,
  kind,
  num,
  optional,
  orderedSet,
  ref,
  setOf,
  str,
  variant,
  type StateType,
} from "./types";
export type { TraceEvent, TraceState } from "./trace";
export {
  unbuiltIn,
  undeclaredIn,
  undeclaredText,
  UNBUILT_RULE,
  UNDECLARED_RULE,
  type Undeclared,
  type UndeclaredKind,
} from "./undeclared";
export { changedPaths, changedScopes } from "./trace_values";
export { toTouch, transformText, type TouchOptions, type TransformEntry } from "./transform";
