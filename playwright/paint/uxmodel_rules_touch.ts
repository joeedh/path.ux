import { type RuleSet } from "../../scripts/uxmodel/check";
import { modelTerms } from "../../scripts/uxmodel/check_terms";
import { TOUCH } from "../../scripts/uxmodel/library";
import { type Profile } from "../../scripts/uxmodel/machine";
import { type Model } from "../../scripts/uxmodel/model";
import { eq, type Term } from "../../scripts/uxmodel/predicate";
import { toTouch, type TouchOptions, type TransformEntry } from "../../scripts/uxmodel/transform";
import { paintDesktopRules } from "./uxmodel_rules";
import { type ControlTexts } from "./uxmodel_rules_custom";

// The paint app's rule set for touch: the desktop set moved by `toTouch`. The decisions it cites
// are the owner's, in
// documentation/plans/2026-12-20-paint-stage-7-mobile-rules.md

/** A fingertip's target in CSS pixels (O1), and the most tool buttons one bar may hold (O2). */
export const TOUCH_OPTIONS: TouchOptions = { minTarget: 44, maxToolButtons: 5 };

/** A fact that the machines' guards read, which the model does not list among its own terms. */
function guardFact(model: Model, path: string): Term {
  const term = modelTerms(model).find((each) => each.path === path);
  if (term === undefined) {
    throw new Error(`no part of the model reads ${path}`);
  }
  return term;
}

/**
 * Touch input for the paint model. The library's `TOUCH` assumes a left button and no modifiers
 * through facts of its own. Paint declares `pointer.button` with other values and reads the
 * modifiers as `pointer.shift` and `pointer.space`, so the same assumptions name paint's facts.
 */
function paintTouch(model: Model): Profile {
  return {
    ...TOUCH,
    assume: [
      eq(guardFact(model, "pointer.button"), "left"),
      eq(guardFact(model, "pointer.shift"), false),
      eq(guardFact(model, "pointer.space"), false),
    ],
  };
}

/** The desktop set as `toTouch` moves it, with nothing settled, and the log of the move. */
export function paintTouchMoved(
  model: Model,
  text: ControlTexts
): { rules: RuleSet; log: TransformEntry[] } {
  const moved = toTouch(paintDesktopRules(model, text), TOUCH_OPTIONS);
  return { ...moved, rules: { ...moved.rules, name: "paint touch", profile: paintTouch(model) } };
}
