import { rulesFor } from "./check";
import type { RuleSet } from "./check_frame";
import { DESKTOP, type Profile } from "./machine";
import { houseRules } from "./mockapps/house_rules";
import type { Model, Rule, Waiver } from "./model";
import type { ControlTexts } from "./review_rules";

// How an app states the rules its model is held to, apart from the house rules every app gets

/** What the app showed, which a rule of its own may read; empty where the model was not read from an app. */
export interface RuleSide {
  /** The text each control showed, by node id. */
  readonly text: ControlTexts;
}

/** The rules an app adds to the house rules and its claimed protocols', and what it excuses. */
export interface UxRules {
  /** The app's own rules over its model, each carrying its reason. */
  readonly rules?: (model: Model, side: RuleSide) => readonly Rule[];
  /** Exemptions, each naming a rule and a subject and giving the reason. */
  readonly waivers?: readonly Waiver[];
  /** The profile the rules are judged under; `DESKTOP` when absent. */
  readonly profile?: Profile;
}

/** Declares an app's rules, which types the module the config's `rules` names. */
export function defineUxRules(rules: UxRules): UxRules {
  return rules;
}

/**
 * The rule set an app's model is checked against: the house rules, its claimed protocols' rules,
 * its guarantees, and then the app's own. The waivers go onto the model, which is where the
 * checker reads them.
 */
export function ruleSetOf(
  model: Model,
  name: string,
  own: UxRules = {},
  side: RuleSide = { text: {} }
): RuleSet {
  for (const waiver of own.waivers ?? []) {
    model.waive(waiver);
  }
  const base = rulesFor(model, name, houseRules);
  return {
    ...base,
    profile: own.profile ?? DESKTOP,
    rules  : [...base.rules, ...(own.rules?.(model, side) ?? [])],
  };
}
