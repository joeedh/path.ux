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
 * Names every path at which two different term objects appear anywhere in the model, its
 * protocol obligations, the rule set or its profile. The checker tells terms apart by identity,
 * so a predicate over one of them says nothing about state that another one binds.
 */
export function strayTerms(model: Model, rules: RuleSet): string[] {
  const seen = new Map<string, Term>();
  const stray = new Set<string>();
  const named = [
    ...modelTerms(model),
    ...model.implementations.flatMap((impl) =>
      (impl.protocol.rules?.(impl) ?? []).flatMap(ruleTerms)
    ),
    ...rules.rules.flatMap(ruleTerms),
    ...(rules.profile?.assume ?? []).flatMap((pred) => termsOf(pred)),
  ];
  for (const term of named) {
    const first = seen.get(term.path);
    if (first === undefined) {
      seen.set(term.path, term);
    } else if (first !== term) {
      stray.add(term.path);
    }
  }
  return [...stray];
}

/**
 * Reports the paths `strayTerms` names, and turns every proved, observed or violated finding
 * into an unverified one, since any of them may rest on one of those terms.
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
      subject: "terms",
      message: `two different terms share the path ${paths}`,
    },
    ...findings.map((finding): Finding =>
      finding.status === "unverified" || finding.status === "waived"
        ? finding
        : {
            ...finding,
            status : "unverified",
            message: `${finding.message}, but two different terms share the path ${paths}`,
          }
    ),
  ];
}
