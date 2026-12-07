import { type Evidence, type Finding, type RuleSet } from "./check_frame";
import {
  familyMember,
  protocolRules,
  type EventPattern,
  type Implementation,
  type Model,
  type Rule,
} from "./model";
import { termsOf, type Pred, type Term } from "./predicate";
import { kindsIn, ref, type Kind } from "./types";

function patternTerms(pattern: EventPattern | undefined): Term[] {
  return [
    ...(pattern?.writes ?? []),
    ...[pattern?.before, pattern?.after].flatMap((pred) =>
      pred === undefined ? [] : termsOf(pred)
    ),
  ];
}

/** Lists the terms a rule names. A rule written as code names those it declares it reads. */
export function ruleTerms(rule: Rule): Term[] {
  switch (rule.kind) {
    case "route":
      return rule.when === undefined ? [] : termsOf(rule.when);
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
        ...(rule.keeps === undefined
          ? []
          : "terms" in rule.keeps
            ? rule.keeps.terms
            : (rule.keeps.except ?? [])),
        ...(rule.ensures === undefined ? [] : termsOf(rule.ensures)),
      ];
    case "custom":
      return [...(rule.reads?.terms ?? [])];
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
    ...[...model.nodes.values()].map((node) => node.present),
    ...model.families.map((family) => family.present),
  ].filter((pred) => pred !== undefined);
  return [
    ...model.terms.values(),
    ...model.bindings.keys(),
    ...commands.flatMap((command) => [...command.reads, ...(command.writes ?? [])]),
    ...[...model.nodes.values()].flatMap((node) => node.writes ?? []),
    ...model.families.map((family) => family.members),
    ...model.implementations.flatMap((impl) => Object.values(impl.state)),
    ...machines.flatMap((def) => Object.values(def.writes ?? {}).flat()),
    ...model.definitions.map((definition) => definition.term),
    ...model.refusalWrites,
    ...model.guarantees.flatMap(ruleTerms),
    ...preds.flatMap((pred) => termsOf(pred)),
  ];
}

/** Lists the kinds a protocol claim names in its arguments and in the types of its slots. */
function claimKinds(impl: Implementation): Kind[] {
  const types = [...Object.values(impl.args.types ?? {})];
  for (const slot of Object.values(impl.protocol.slots)) {
    // a slot whose type cannot be built is reported by the protocol check
    try {
      types.push(slot.type(impl.args));
    } catch {
      continue;
    }
  }
  return [
    ...(impl.args.kind === undefined ? [] : kindsIn(ref(impl.args.kind))),
    ...types.flatMap(kindsIn),
  ];
}

/** Names the keys at which more than one distinct object appears, in the order first met. */
function clashes<T>(items: readonly T[], key: (item: T) => string): string[] {
  const seen = new Map<string, T>();
  const out = new Set<string>();
  for (const item of items) {
    const first = seen.get(key(item));
    if (first === undefined) {
      seen.set(key(item), item);
    } else if (first !== item) {
      out.add(key(item));
    }
  }
  return [...out];
}

/** Lists the terms that key the values of a snapshot and of each traced input. */
export function evidenceTerms(evidence: Evidence): Term[] {
  return [
    ...(evidence.snapshot?.values.keys() ?? []),
    ...(evidence.trace ?? []).flatMap((event) => [
      ...event.before.values.keys(),
      ...event.after.values.keys(),
      ...(event.facts?.keys() ?? []),
    ]),
  ];
}

/**
 * Lists the node ids that the evidence names and a check looks up in the model: the nodes a
 * snapshot records, and the focus a traced input names. A taker that names no declared node is a
 * problem of that input alone, which `traceFormFindings` reports.
 */
function evidenceNodes(evidence: Evidence): string[] {
  const out = [...(evidence.snapshot?.nodes.keys() ?? [])];
  for (const event of evidence.trace ?? []) {
    for (const focus of [event.before.focus, event.after.focus]) {
      if (focus !== undefined) {
        out.push(focus);
      }
    }
  }
  return out;
}

/**
 * Says why no result can stand when two different objects share a term's path or a kind's name
 * anywhere in the model, its protocol claims, the rule set, its profile or the evidence, or when
 * the evidence names a node the model does not declare. The checker tells
 * terms and kinds apart by identity, so a predicate or a type over one of them says nothing
 * about state that the other one describes.
 */
export function strayNames(model: Model, rules: RuleSet, evidence: Evidence = {}): string[] {
  const terms = [
    ...modelTerms(model),
    ...evidenceTerms(evidence),
    ...model.implementations.flatMap((impl) => protocolRules(impl).flatMap(ruleTerms)),
    ...rules.rules.flatMap(ruleTerms),
    ...(rules.profile?.assume ?? []).flatMap((pred) => termsOf(pred)),
  ];
  const kinds = [
    ...[...model.kinds.values()].flatMap((k) => kindsIn(ref(k))),
    ...terms.flatMap((term) => kindsIn(term.type)),
    ...model.implementations.flatMap(claimKinds),
    ...[...model.guarantees, ...rules.rules]
      .flatMap((rule) => (rule.kind === "custom" ? (rule.reads?.kinds ?? []) : []))
      .flatMap((k) => kindsIn(ref(k))),
  ];
  const paths = clashes(terms, (term) => term.path);
  // a protocol whose `rules` builds a term gives each claim its own object at the path
  const inline = [...new Set(model.implementations.map((impl) => impl.protocol))].flatMap(
    (protocol) => {
      const built = model.implementations
        .filter((impl) => impl.protocol === protocol)
        .flatMap((impl) => protocolRules(impl).flatMap(ruleTerms));
      const own = clashes(built, (term) => term.path).filter((path) => paths.includes(path));
      return own.length === 0
        ? []
        : [`the protocol ${protocol.name} builds ${own.join(", ")} in \`rules\` for each claim`];
    }
  );
  const fix =
    inline.length === 0
      ? ""
      : `; ${inline.join("; ")}, and a protocol must build its terms once, outside \`rules\``;
  const names = clashes(kinds, (k) => k.name);
  const nodes = [...new Set(evidenceNodes(evidence))].filter(
    (id) => !model.nodes.has(id) && !model.families.some((f) => familyMember(f, id) !== undefined)
  );
  return [
    ...new Set([
      ...model.withdrawn,
      ...(nodes.length === 0
        ? []
        : [`the evidence names the node ${nodes.join(", ")}, which the model does not declare`]),
      ...(paths.length === 0
        ? []
        : [`two different terms share the path ${paths.join(", ")}${fix}`]),
      ...(names.length === 0 ? [] : [`two different kinds share the name ${names.join(", ")}`]),
    ]),
  ];
}

/**
 * Reports each reason `strayNames` gives, and turns every proved, observed or violated finding
 * into an unverified one, since any of them may rest on one of those terms or kinds.
 */
export function withdrawForStrayNames(
  findings: readonly Finding[],
  reasons: readonly string[]
): Finding[] {
  if (reasons.length === 0) {
    return [...findings];
  }
  return [
    ...reasons.map((message): Finding => ({
      rule   : "well-formed",
      status : "violated",
      tier   : "static",
      subject: "names",
      message,
    })),
    ...withdraw(findings, reasons),
  ];
}

/**
 * Turns every proved, observed or violated finding into an unverified one that names the
 * reasons. A finding that states one of the reasons itself stands.
 */
export function withdraw(findings: readonly Finding[], reasons: readonly string[]): Finding[] {
  if (reasons.length === 0) {
    return [...findings];
  }
  const why = reasons.join("; ");
  return findings.map((finding): Finding =>
    finding.status === "unverified" ||
    finding.status === "waived" ||
    reasons.includes(finding.message)
      ? finding
      : { ...finding, status: "unverified", message: `${finding.message}, but ${why}` }
  );
}
