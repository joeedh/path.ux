import { type Finding, type RuleSet } from "./check_frame";
import { type EventPattern, type Model, type Rule } from "./model";
import { termsOf, type Pred, type Term } from "./predicate";

function patternTerms(pattern: EventPattern | undefined): Term[] {
  return [pattern?.before, pattern?.after].flatMap((pred) =>
    pred === undefined ? [] : termsOf(pred)
  );
}

/** Lists the terms a rule names. A rule written as code names none that can be read. */
export function ruleTerms(rule: Rule): Term[] {
  switch (rule.kind) {
    case "enabled":
      return termsOf(rule.when);
    case "invariant":
      return termsOf(rule.holds);
    case "press-covered":
      return termsOf(rule.within);
    case "trace":
      return [
        ...patternTerms(rule.at),
        ...patternTerms(rule.since?.event),
        ...patternTerms(rule.since?.until),
        ...(rule.keeps !== undefined && "terms" in rule.keeps ? rule.keeps.terms : []),
        ...(rule.ensures === undefined ? [] : termsOf(rule.ensures)),
      ];
    default:
      return [];
  }
}

/** Lists every term a model names, in its declarations, its predicates and its guarantees. */
export function modelTerms(model: Model): Term[] {
  const machines = [...model.machines.values()];
  const commands = [...model.commands.values()];
  const preds: Pred[] = [
    ...commands.map((command) => command.requires),
    ...[...model.keymaps.values()].map((keymap) => keymap.when),
    ...machines.flatMap((def) => [def.when, ...def.transitions.map((t) => t.when)]),
    ...model.definitions.map((definition) => definition.is),
  ].filter((pred) => pred !== undefined);
  return [
    ...model.terms.values(),
    ...model.bindings.keys(),
    ...commands.flatMap((command) => [...command.reads, ...(command.writes ?? [])]),
    ...[...model.nodes.values()].flatMap((node) =>
      node.writes === undefined ? [] : [node.writes]
    ),
    ...model.families.map((family) => family.members),
    ...model.implementations.flatMap((impl) => Object.values(impl.state)),
    ...machines.flatMap((def) => Object.values(def.writes ?? {}).flat()),
    ...model.definitions.map((definition) => definition.term),
    ...model.guarantees.flatMap(ruleTerms),
    ...preds.flatMap((pred) => termsOf(pred)),
  ];
}

/**
 * Names the paths at which a rule set or its profile names a different term from the one the
 * model names. The checker tells terms apart by identity, so such a rule reads state the model
 * never binds, and a profile's assumption does not constrain the model's facts.
 */
export function strayTerms(model: Model, rules: RuleSet): string[] {
  const own = new Map<string, Term>();
  for (const term of modelTerms(model)) {
    if (!own.has(term.path)) {
      own.set(term.path, term);
    }
  }
  const named = [
    ...rules.rules.flatMap(ruleTerms),
    ...(rules.profile?.assume ?? []).flatMap((pred) => termsOf(pred)),
  ];
  const stray = named.filter((term) => own.has(term.path) && own.get(term.path) !== term);
  return [...new Set(stray.map((term) => term.path))];
}

/**
 * Reports the stray terms `strayTerms` names, and turns every proved, observed or violated
 * finding into an unverified one, since any of them may rest on such a term.
 */
export function withdrawForStrayTerms(
  findings: readonly Finding[],
  stray: readonly string[]
): Finding[] {
  if (stray.length === 0) {
    return [...findings];
  }
  const paths = stray.join(", ");
  return [
    {
      rule   : "well-formed",
      status : "violated",
      tier   : "static",
      subject: "rules",
      message: `the rule set names a term at ${paths} that is not the model's term at that path`,
    },
    ...findings.map((finding): Finding =>
      finding.status === "unverified" || finding.status === "waived"
        ? finding
        : {
            ...finding,
            status : "unverified",
            message: `${finding.message}, but the rule set names a term at ${paths} that is not the model's`,
          }
    ),
  ];
}
