import { type MeasuredControl } from "../../paint/uxmodel/touch_measure";
import { type ChromeCount } from "../../scripts/uxadapter/types";

// The rules that only matter on touch, written as code over what the page measured of each drawn
// control. The measurements are no facts of the model, so the transformation cannot move them.
// Each rule is described in documentation/plans/2026-12-20-paint-stage-7-rules.md

/** What a rule set for touch reads beside the model and the snapshot. */
export interface TouchSide {
  /** Each drawn control of the snapshot's state. */
  readonly controls: readonly MeasuredControl[];
  /** How wide the area is that takes a press on each shape, in CSS pixels. */
  readonly shapes: readonly { readonly shape: number; readonly run: number }[];
  /** The chrome drawn in each state the reader entered, by scope and state. */
  readonly chrome: Readonly<Record<string, Readonly<Record<string, ChromeCount>>>>;
  /** Pairs of states, the first before something opened and the second after it closed. */
  readonly closings: readonly (readonly [string, string])[];
}
