import {
  type CommandSelector,
  type Implementation,
  type Model,
  type Rule,
  type Snapshot,
} from "./model";
import { always, evalPred, not, predText, type Pred, type Term } from "./predicate";
import { implies, witnessText } from "./solve";
import { typeText, validateValue, type StateType } from "./types";

/**
 * The outcome of one check. `proved` holds in every state and needed no running app. `observed`
 * holds on the evidence supplied and is not a proof. `unverified` could not be decided.
 */
export type Status = "proved" | "observed" | "violated" | "unverified";

export type Tier = "static" | "snapshot" | "trace";

export interface Finding {
  readonly rule: string;
  readonly status: Status;
  readonly tier: Tier;
  /** The command, node, term or scope the finding is about. */
  readonly subject: string;
  readonly message: string;
}

export interface RuleSet {
  readonly name: string;
  readonly rules: readonly Rule[];
}

export interface Evidence {
  readonly snapshot?: Snapshot;
}

/** Puts a key chord into one spelling, so that `Ctrl+a` and `ctrl+A` compare equal. */
export function normalizeChord(chord: string): string {
  const parts = chord.split("+").map((part) => part.trim());
  const key = parts.pop() ?? "";
  const mods = parts.map((mod) => mod.toLowerCase()).sort();
  return [...mods, key.length === 1 ? key.toUpperCase() : key].join("+");
}

function sameType(a: StateType, b: StateType): boolean {
  if (a.t !== b.t) {
    return false;
  }
  switch (a.t) {
    case "enum":
    case "variant":
      return a.name === (b as typeof a).name;
    case "ref":
      return a.kind === (b as typeof a).kind;
    case "optional":
      return sameType(a.of, (b as typeof a).of);
    case "set":
      return a.ordered === (b as typeof a).ordered && sameType(a.of, (b as typeof a).of);
    default:
      return true;
  }
}

/** Expands the obligations of one protocol claim into rules. */
export function rulesOfImplementation(impl: Implementation): Rule[] {
  const rules: Rule[] = [];
  for (const [name, action] of Object.entries(impl.protocol.actions)) {
    const command = impl.actions[name];
    if (command === undefined) {
      continue;
    }
    rules.push({
      kind    : "route",
      id      : `${impl.protocol.name}.${name}.route@${impl.scope}`,
      why     : action.why,
      commands: { ids: [command] },
      anyOf   : action.anyOf,
    });
  }
  rules.push(...(impl.protocol.rules?.(impl) ?? []));
  return rules;
}

/**
 * Builds the rule set an application is checked against: the house rules, the obligations of
 * every protocol it claims, and the guarantees it states about itself.
 */
export function rulesFor(model: Model, name: string, house: readonly Rule[]): RuleSet {
  const rules = [...house];
  for (const impl of model.implementations) {
    rules.push(...rulesOfImplementation(impl));
  }
  rules.push(...model.guarantees);
  return { name, rules };
}

function selected(model: Model, selector: CommandSelector): string[] {
  if ("ids" in selector) {
    return [...selector.ids];
  }
  const except = selector.except ?? [];
  return [...model.commands.keys()].filter((id) => !except.includes(id));
}

function checkImplementation(model: Model, impl: Implementation): Finding[] {
  const out: Finding[] = [];
  const rule = `protocol:${impl.protocol.name}@${impl.scope}`;

  for (const [name, slot] of Object.entries(impl.protocol.slots)) {
    const term = impl.state[name];
    if (term === undefined) {
      if (slot.required) {
        out.push({
          rule,
          status : "violated",
          tier   : "static",
          subject: name,
          message: `the required state ${name} is not bound`,
        });
      }
      continue;
    }
    const expected = slot.type(impl.args);
    const ok = sameType(term.type, expected);
    out.push({
      rule,
      status : ok ? "proved" : "violated",
      tier   : "static",
      subject: term.path,
      message: ok
        ? `${name} is bound to ${term.path}: ${typeText(term.type)}`
        : `${name} needs ${typeText(expected)} but ${term.path} is ${typeText(term.type)}`,
    });
  }

  for (const [name, action] of Object.entries(impl.protocol.actions)) {
    const command = impl.actions[name];
    if (command === undefined) {
      if (action.required) {
        out.push({
          rule,
          status : "violated",
          tier   : "static",
          subject: name,
          message: `the required action ${name} is not bound to a command`,
        });
      }
    } else if (!model.commands.has(command)) {
      out.push({
        rule,
        status : "violated",
        tier   : "static",
        subject: name,
        message: `${name} is bound to the unknown command ${command}`,
      });
    }
  }
  return out;
}

function checkEnabled(
  model: Model,
  rule: Extract<Rule, { kind: "enabled" }>,
  assume: readonly Pred[],
  evidence: Evidence
): Finding {
  const command = model.commands.get(rule.command);
  const base = { rule: rule.id, subject: rule.command };
  const wanted = rule.expect ? "enabled" : "disabled";

  if (command === undefined) {
    return { ...base, status: "violated", tier: "static", message: "the command is not known" };
  }

  if (!command.opaque) {
    const requires = command.requires ?? always;
    const goal = rule.expect ? requires : not(requires);
    const result = implies(rule.when, goal, assume);
    if (result.status === "holds") {
      return {
        ...base,
        status : "proved",
        tier   : "static",
        message: `${wanted} whenever ${predText(rule.when)}`,
      };
    }
    if (result.status === "fails") {
      return {
        ...base,
        status : "violated",
        tier   : "static",
        message: `not ${wanted} when ${witnessText(result.witness)}`,
      };
    }
    return { ...base, status: "unverified", tier: "static", message: result.reason };
  }

  // an opaque availability check can only be compared with what a running app reports
  const snapshot = evidence.snapshot;
  if (snapshot === undefined) {
    return {
      ...base,
      status : "unverified",
      tier   : "static",
      message: "availability is decided in opaque code, and no snapshot was supplied",
    };
  }
  const env = (term: Term) => snapshot.values.get(term);
  if (!evalPred(rule.when, env)) {
    return {
      ...base,
      status : "unverified",
      tier   : "snapshot",
      message: "the snapshot is not in a state the rule speaks about",
    };
  }
  const state = snapshot.commands.get(rule.command);
  const ok = state !== undefined && state.enabled === rule.expect;
  return {
    ...base,
    status : ok ? "observed" : "violated",
    tier   : "snapshot",
    message: ok
      ? `${wanted} in this snapshot`
      : `not ${wanted} in this snapshot${state?.refusal ? `: ${state.refusal}` : ""}`,
  };
}

function checkDeadBindings(
  model: Model,
  rule: Extract<Rule, { kind: "no-dead-bindings" }>,
  assume: readonly Pred[]
): Finding[] {
  const out: Finding[] = [];
  for (const chain of model.chains.values()) {
    const order = [...chain.keymaps];
    if (model.keyFallbacks.screenKeymap !== undefined) {
      order.push(model.keyFallbacks.screenKeymap);
    }
    const seen: { chord: string; keymap: string; command: string; when: Pred }[] = [];
    let dead = 0;

    for (const id of order) {
      const keymap = model.keymaps.get(id);
      if (keymap === undefined) {
        out.push({
          rule   : rule.id,
          status : "violated",
          tier   : "static",
          subject: chain.scope,
          message: `the chain names the unknown keymap ${id}`,
        });
        continue;
      }
      const when = keymap.when ?? always;
      for (const binding of keymap.bindings) {
        const chord = normalizeChord(binding.chord);
        for (const earlier of seen) {
          if (earlier.chord !== chord) {
            continue;
          }
          // the later binding is dead when the earlier keymap applies in every state it does
          const result = implies(when, earlier.when, assume);
          if (result.status === "holds") {
            dead++;
            out.push({
              rule   : rule.id,
              status : "violated",
              tier   : "static",
              subject: `${chain.scope}: ${chord}`,
              message: `${binding.command} in keymap ${id} can never run: keymap ${earlier.keymap} binds ${chord} to ${earlier.command} first`,
            });
            break;
          }
        }
        seen.push({ chord, keymap: id, command: binding.command, when });
      }
    }

    if (dead === 0) {
      out.push({
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: chain.scope,
        message: `every binding in the chain ${order.join(" > ")} can run`,
      });
    }
  }
  return out;
}

function checkConsistentChords(
  model: Model,
  rule: Extract<Rule, { kind: "consistent-chords" }>
): Finding[] {
  const chordsByScope = new Map<string, string>();
  for (const impl of model.implementations) {
    const command = impl.actions[rule.action];
    if (impl.protocol.name !== rule.protocol || command === undefined) {
      continue;
    }
    const screen = model.keyFallbacks.screenKeymap;
    const chords = model
      .routesTo(command)
      .filter((route) => route.via === "hotkey")
      .filter((route) => route.scope === impl.scope || route.keymap === screen)
      .map((route) => normalizeChord(route.chord ?? ""))
      .sort();
    chordsByScope.set(impl.scope, [...new Set(chords)].join(", ") || "(no hotkey)");
  }

  const distinct = new Set(chordsByScope.values());
  const subject = `${rule.protocol}.${rule.action}`;
  if (distinct.size <= 1) {
    return [
      {
        rule  : rule.id,
        status: "proved",
        tier  : "static",
        subject,
        message: `${chordsByScope.size} editor(s) agree on ${[...distinct][0] ?? "(none)"}`,
      },
    ];
  }
  const detail = [...chordsByScope].map(([scope, chords]) => `${scope}: ${chords}`).join("; ");
  return [
    {
      rule  : rule.id,
      status: "violated",
      tier  : "static",
      subject,
      message: `editors bind different keys: ${detail}`,
    },
  ];
}

function checkRule(
  model: Model,
  rule: Rule,
  assume: readonly Pred[],
  evidence: Evidence
): Finding[] {
  switch (rule.kind) {
    case "route":
      return selected(model, rule.commands).map((id): Finding => {
        const routes = model.routesTo(id);
        const ok = routes.some((route) => rule.anyOf.includes(route.via));
        const have = [...new Set(routes.map((route) => route.via))].join(", ") || "none";
        return {
          rule   : rule.id,
          status : ok ? "proved" : "violated",
          tier   : "static",
          subject: id,
          message: ok
            ? `reachable by ${have}`
            : `needs a route by ${rule.anyOf.join(" or ")}; has ${have}`,
        };
      });

    case "enabled":
      return [checkEnabled(model, rule, assume, evidence)];

    case "invariant": {
      const snapshot = evidence.snapshot;
      if (snapshot === undefined) {
        return [
          {
            rule   : rule.id,
            status : "unverified",
            tier   : "static",
            subject: predText(rule.holds),
            message: "an invariant is an assumption until a snapshot or a trace tests it",
          },
        ];
      }
      const ok = evalPred(rule.holds, (term) => snapshot.values.get(term));
      return [
        {
          rule   : rule.id,
          status : ok ? "observed" : "violated",
          tier   : "snapshot",
          subject: predText(rule.holds),
          message: ok ? "holds in this snapshot" : "does not hold in this snapshot",
        },
      ];
    }

    case "unique-keys": {
      const clashes = model.problems.filter((problem) => problem.includes("appears twice"));
      if (clashes.length === 0) {
        return [
          {
            rule   : rule.id,
            status : "proved",
            tier   : "static",
            subject: "nodes",
            message: `${model.nodes.size} node keys are unique within their scopes`,
          },
        ];
      }
      return clashes.map((message) => ({
        rule   : rule.id,
        status : "violated",
        tier   : "static",
        subject: "nodes",
        message,
      }));
    }

    case "no-dead-bindings":
      return checkDeadBindings(model, rule, assume);

    case "consistent-chords":
      return checkConsistentChords(model, rule);

    case "valid-state": {
      const snapshot = evidence.snapshot;
      if (snapshot === undefined) {
        return [];
      }
      const out: Finding[] = [];
      for (const term of model.terms.values()) {
        if (term.fact) {
          continue;
        }
        if (!snapshot.values.has(term)) {
          out.push({
            rule   : rule.id,
            status : "violated",
            tier   : "snapshot",
            subject: term.path,
            message: "the state is declared but nothing reads it",
          });
          continue;
        }
        const problem = validateValue(term.type, snapshot.values.get(term));
        out.push({
          rule   : rule.id,
          status : problem === undefined ? "observed" : "violated",
          tier   : "snapshot",
          subject: term.path,
          message: problem ?? `fits ${typeText(term.type)}`,
        });
      }
      return out;
    }
  }
}

/** Runs a rule set against a model, and against a snapshot when one is supplied. */
export function check(model: Model, rules: RuleSet, evidence: Evidence = {}): Finding[] {
  const assume = rules.rules.flatMap((rule) => (rule.kind === "invariant" ? [rule.holds] : []));
  const out: Finding[] = [];

  for (const problem of model.problems) {
    if (!problem.includes("appears twice")) {
      out.push({
        rule   : "well-formed",
        status : "violated",
        tier   : "static",
        subject: "model",
        message: problem,
      });
    }
  }
  for (const impl of model.implementations) {
    out.push(...checkImplementation(model, impl));
  }
  for (const rule of rules.rules) {
    out.push(...checkRule(model, rule, assume, evidence));
  }
  return out;
}

export function count(findings: readonly Finding[], status: Status): number {
  return findings.filter((finding) => finding.status === status).length;
}

/** Renders findings as text, with the violations first. */
export function reportText(findings: readonly Finding[]): string {
  const order: Status[] = ["violated", "unverified", "observed", "proved"];
  const lines: string[] = [];
  for (const status of order) {
    const group = findings.filter((finding) => finding.status === status);
    if (group.length === 0) {
      continue;
    }
    lines.push(`${status} (${group.length})`);
    for (const finding of group) {
      lines.push(`  [${finding.tier}] ${finding.rule}: ${finding.subject}: ${finding.message}`);
    }
  }
  return lines.join("\n");
}
