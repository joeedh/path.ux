import {
  commandClaimsOf,
  definitionPred,
  handlerWritesId,
  restsOn,
  type Assumption,
  type Finding,
  type Frame,
  type RuleSet,
  type Evidence,
  type Status,
} from "./check_frame";
import { checkEnabled, definitionsInSnapshot, profileInTrace } from "./check_evidence";
import { checkBorrowedKeys, checkConsistentChords, checkDeadBindings } from "./check_keys";
import { checkMachines, checkPressCovered, checkQuietPress, checkSurfaces } from "./check_machines";
import { checkConsistentVia, checkRoute } from "./check_routes";
import { startRivals } from "./check_starts";
import { normalizeChord } from "./keys";
import { DESKTOP, startCommand, transitionText, type Profile } from "./machine";
import {
  familyMember,
  implId,
  nodeId,
  type FamilyDef,
  type Implementation,
  type Model,
  type Rule,
  type Waiver,
} from "./model";
import {
  always,
  and,
  contains,
  evalRecorded,
  memberOf,
  nonEmpty,
  predText,
  state,
  termsOf,
  type Pred,
} from "./predicate";
import { satisfiable } from "./solve";
import { traceFindings } from "./trace";
import { checkTraceRule } from "./trace_rules";
import { optional, typeText, validateValue, type StateType } from "./types";

export type { Evidence, Finding, RuleSet, Status, Tier } from "./check_frame";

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
      id      : `${impl.protocol.name}.${name}.route@${implId(impl)}`,
      why     : action.why,
      commands: { ids: [command] },
      anyOf   : action.anyOf,
      scope   : impl.scope,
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
  return { name, rules, waivers: model.waivers };
}

function checkImplementation(model: Model, impl: Implementation): Finding[] {
  const out: Finding[] = [];
  const rule = `protocol:${impl.protocol.name}@${implId(impl)}`;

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
    let expected: StateType;
    try {
      expected = slot.type(impl.args);
    } catch (error) {
      out.push({
        rule,
        status : "violated",
        tier   : "static",
        subject: name,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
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

function checkMinTarget(frame: Frame, rule: Extract<Rule, { kind: "min-target" }>): Finding[] {
  // what is pressed inside a pointer surface is not a node, so a surface is left out
  const controls = [
    ...[...frame.model.nodes.values()]
      .filter((node) => !node.roles.includes("pointer-surface"))
      .map((node) => ({ id: `${node.scope}/${node.key}`, size: node.size })),
    ...frame.model.families.map((family) => ({
      id  : `${family.scope}/${family.pattern}`,
      size: family.size,
    })),
  ];

  const out = controls.flatMap((entry): Finding[] => {
    const base = { rule: rule.id, tier: "static", subject: entry.id } as const;
    if (entry.size === undefined) {
      return [{ ...base, status: "unverified", message: "declares no size" }];
    }
    return entry.size < rule.min
      ? [
          {
            ...base,
            status : "violated",
            message: `is ${entry.size} pixels on its shorter side, and needs ${rule.min}`,
          },
        ]
      : [];
  });
  if (out.length > 0) {
    return out;
  }
  return [
    {
      rule   : rule.id,
      status : "proved",
      tier   : "static",
      subject: "nodes",
      message: `each of ${controls.length} control(s) declares at least ${rule.min} pixels`,
    },
  ];
}

function checkMaxControls(frame: Frame, rule: Extract<Rule, { kind: "max-controls" }>): Finding[] {
  const counts = new Map<string, number>();
  for (const node of frame.model.nodes.values()) {
    if (node.roles.includes(rule.role)) {
      counts.set(node.scope, (counts.get(node.scope) ?? 0) + 1);
    }
  }
  return [...counts].map(([scope, count]): Finding => {
    const ok = count <= rule.max;
    return {
      rule   : rule.id,
      status : ok ? "proved" : "violated",
      tier   : "static",
      subject: scope,
      message: `holds ${count} control(s) with the role ${rule.role}${ok ? "" : `, and ${rule.max} fit`}`,
    };
  });
}

/** Splits a family's full id pattern at its `*`. */
function patternParts(family: FamilyDef): [string, string] {
  const [head, tail = ""] = nodeId({ scope: family.scope, key: family.pattern }).split("*");
  return [head, tail];
}

/** Answers whether two families can give a member of each one id, by the solver. */
function membersMeet(frame: Frame, a: FamilyDef, b: FamilyDef) {
  if (a.members === b.members) {
    return satisfiable(nonEmpty(a.members), frame.assume).status;
  }
  const type = a.members.type;
  const probe = state("unique-keys.member", optional(type.t === "set" ? type.of : type));
  return satisfiable(and(memberOf(probe, a.members), memberOf(probe, b.members)), frame.assume)
    .status;
}

/**
 * Checks that no two nodes can share an id. A family member's id is its family's pattern with
 * the member's id in place of `*`, so a plain node or another family's members can take the same
 * id. Where only the alphabet of member ids could decide it, the clash is unverified.
 */
function checkUniqueKeys(frame: Frame, rule: Extract<Rule, { kind: "unique-keys" }>): Finding[] {
  const { model } = frame;
  const violated = model.problems.filter((problem) => problem.includes("appears twice"));
  const unverified: string[] = [];
  const record = (status: "yes" | "no" | "unknown", message: string) => {
    if (status === "yes") {
      violated.push(message);
    } else if (status === "unknown") {
      unverified.push(`${message}, which could not be decided`);
    }
  };
  for (const family of model.families) {
    const where = `the family ${nodeId({ scope: family.scope, key: family.pattern })}`;
    for (const id of model.nodes.keys()) {
      const member = familyMember(family, id);
      if (member !== undefined) {
        const status = satisfiable(contains(family.members, member), frame.assume).status;
        record(status, `the node ${id} has the id that the member ${member} of ${where} has`);
      }
    }
  }
  model.families.forEach((a, i) => {
    for (const b of model.families.slice(i + 1)) {
      // one pattern in one scope is reported when the second family is added
      if (a.scope === b.scope && a.pattern === b.pattern) {
        continue;
      }
      const [headA, tailA] = patternParts(a);
      const [headB, tailB] = patternParts(b);
      const where = `the families ${a.pattern} in ${a.scope} and ${b.pattern} in ${b.scope}`;
      if (headA === headB && tailA === tailB) {
        record(membersMeet(frame, a, b), `${where} give their members the same ids`);
      } else if (
        (headA.startsWith(headB) || headB.startsWith(headA)) &&
        (tailA.endsWith(tailB) || tailB.endsWith(tailA))
      ) {
        unverified.push(
          `${where} can give two members one id only if a member id holds the text between them`
        );
      }
    }
  });
  if (violated.length === 0 && unverified.length === 0) {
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
  const finding = (status: Status) => (message: string) =>
    ({ rule: rule.id, status, tier: "static", subject: "nodes", message }) as const;
  return [...violated.map(finding("violated")), ...unverified.map(finding("unverified"))];
}

function checkRule(frame: Frame, rule: Rule): Finding[] {
  const { model, evidence } = frame;
  switch (rule.kind) {
    case "route":
      return checkRoute(frame, rule);

    case "enabled":
      return [checkEnabled(frame, rule)];

    case "invariant": {
      const snapshot = evidence.snapshot;
      if (snapshot === undefined) {
        return evidence.trace !== undefined
          ? []
          : [
              {
                rule   : rule.id,
                status : "unverified",
                tier   : "static",
                subject: predText(rule.holds),
                message: "an invariant is an assumption until a snapshot or a trace tests it",
              },
            ];
      }
      const ok = evalRecorded(rule.holds, snapshot.values);
      if (ok === undefined) {
        const missing = termsOf(rule.holds)
          .filter((term) => !snapshot.values.has(term))
          .map((term) => term.path);
        // a trace, when one is supplied, tests the invariant on its own states
        return evidence.trace !== undefined
          ? []
          : [
              {
                rule   : rule.id,
                status : "unverified",
                tier   : "snapshot",
                subject: predText(rule.holds),
                message: `reads ${missing.join(", ")}, which the snapshot does not record`,
              },
            ];
      }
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

    case "unique-keys":
      return checkUniqueKeys(frame, rule);

    case "no-dead-bindings":
      return checkDeadBindings(frame, rule);

    case "no-borrowed-keys":
      return checkBorrowedKeys(frame, rule);

    case "consistent-chords":
      return checkConsistentChords(frame, rule);

    case "machines-sound":
      return checkMachines(frame, rule);

    case "quiet-press":
      return checkQuietPress(frame, rule);

    case "surfaces-declared":
      return checkSurfaces(frame, rule);

    case "press-covered":
      return checkPressCovered(frame, rule);

    case "consistent-via":
      return checkConsistentVia(frame, rule);

    case "min-target":
      return checkMinTarget(frame, rule);

    case "max-controls":
      return checkMaxControls(frame, rule);

    case "trace":
      return checkTraceRule(model, rule, evidence.trace);

    case "custom":
      return rule
        .check(model, { snapshot: evidence.snapshot, trace: evidence.trace })
        .map((result) => {
          const tier = result.tier ?? "static";
          // a result drawn from evidence that was not supplied decides nothing
          const absent =
            (tier === "trace" && evidence.trace === undefined) ||
            (tier === "snapshot" && evidence.snapshot === undefined);
          return {
            rule  : rule.id,
            status: absent
              ? "unverified"
              : !result.ok
                ? "violated"
                : tier === "static"
                  ? "proved"
                  : "observed",
            tier,
            subject: result.subject,
            message: absent
              ? `${result.message}; the rule reports ${tier} evidence, and none was supplied`
              : result.message,
          };
        });

    case "valid-state": {
      const snapshot = evidence.snapshot;
      if (snapshot === undefined) {
        return [
          {
            rule   : rule.id,
            status : "unverified",
            tier   : "static",
            subject: "state",
            message: "declared types are tested against values only when a snapshot is supplied",
          },
        ];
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

/**
 * Runs a rule set against a model, and against a snapshot or a trace when one is supplied.
 * Invariants in the rule set are assumptions for the static proofs. A proof that rests on an
 * invariant the evidence breaks is reported as unverified.
 */
export function check(model: Model, rules: RuleSet, evidence: Evidence = {}): Finding[] {
  const assumptions: Assumption[] = model.definitions.map((definition) => ({
    id  : `definition:${definition.term.path}`,
    pred: definitionPred(definition),
  }));
  for (const rule of rules.rules) {
    const known = assumptions.some((entry) => predText(entry.pred) === predTextOf(rule));
    if (rule.kind === "invariant" && !known) {
      assumptions.push({ id: rule.id, pred: rule.holds });
    }
  }
  const frame: Frame = {
    model,
    profile: rules.profile ?? DESKTOP,
    assumptions,
    assume: assumptions.map((entry) => entry.pred),
    evidence,
  };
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
  // a command a row starts on may be registered after the machine, so it is looked up here
  for (const def of model.machines.values()) {
    for (const t of def.transitions) {
      const command = startCommand(t.on);
      if (command !== undefined && !model.commands.has(command)) {
        out.push({
          rule   : "well-formed",
          status : "violated",
          tier   : "static",
          subject: "model",
          message: `machine ${def.id}: ${transitionText(t)}: ${command} is not a command of the model`,
        });
      }
    }
  }
  for (const popup of model.scopes.values()) {
    const opened = [...model.nodes.values()].some((node) => node.opens === popup.id);
    if (popup.kind === "popup" && !opened) {
      out.push({
        rule   : "well-formed",
        status : "violated",
        tier   : "static",
        subject: popup.id,
        message: "no declared control opens this popup, so nothing in it can be reached",
      });
    }
  }
  for (const impl of model.implementations) {
    out.push(...checkImplementation(model, impl));
  }
  // invariants that cannot hold together would prove anything, so each is tested with the rest
  for (const entry of assumptions) {
    if (satisfiable(entry.pred, frame.assume).status === "no") {
      out.push({
        rule   : entry.id,
        status : "violated",
        tier   : "static",
        subject: predText(entry.pred),
        message: "cannot hold together with the other invariants over the same state",
      });
    }
  }
  for (const rule of rules.rules) {
    for (const finding of checkRule(frame, rule)) {
      // a path through a machine is judged by what its handlers and commands declare they write,
      // and what a check names itself, such as an exclusive gesture, is added after those
      const handlers = [
        ...handlerClaims(frame, rule, finding.subject),
        ...commandClaims(frame, rule, finding.subject),
      ];
      const stated = finding.given ?? [];
      if (finding.status === "proved") {
        const consulted = restsOn(frame, consultedBy(frame, rule, finding.subject));
        const given = [...new Set([...consulted, ...handlers, ...stated])];
        out.push(given.length > 0 ? { ...finding, given } : finding);
      } else if (finding.status === "violated" && handlers.length + stated.length > 0) {
        out.push({ ...finding, given: [...handlers, ...stated] });
      } else {
        out.push(finding);
      }
    }
  }
  if (evidence.snapshot !== undefined) {
    out.push(...definitionsInSnapshot(model, evidence.snapshot));
  }
  if (evidence.trace !== undefined) {
    const invariants = [
      ...model.definitions.map((definition) => ({
        id     : `definition:${definition.term.path}`,
        pred   : definitionPred(definition),
        subject: definition.term.path,
      })),
      ...rules.rules.flatMap((rule) =>
        rule.kind === "invariant" ? [{ id: rule.id, pred: rule.holds }] : []
      ),
    ];
    out.push(...traceFindings(model, invariants, evidence.trace));
    out.push(...profileInTrace(frame.profile, evidence.trace));
  }

  const broken = new Set(
    out
      .filter((finding) => finding.status === "violated")
      .flatMap((finding) => [finding.rule, ...(finding.breaks ?? [])])
  );
  const used = new Set<Waiver>();
  const settled = out.map((finding): Finding => {
    const lost = finding.given?.find((id) => broken.has(id));
    if ((finding.status === "proved" || finding.status === "violated") && lost !== undefined) {
      return {
        ...finding,
        status : "unverified",
        message: `${finding.message}, but only given ${lost}, which the evidence breaks`,
      };
    }
    const waiver = model.waivers.find(
      (entry) => entry.rule === finding.rule && entry.subject === finding.subject
    );
    // a waiver for a finding the rule could not decide is kept, and is not reported stale
    if (finding.status === "unverified" && waiver !== undefined) {
      used.add(waiver);
      return {
        ...finding,
        message: `${finding.message}; a waiver names it, which applies only if the rule finds a violation`,
      };
    }
    if (finding.status === "violated" && waiver !== undefined) {
      used.add(waiver);
      if (judgedFor(waiver, rules, frame.profile)) {
        return {
          ...finding,
          status : "waived",
          message: `${finding.message}; waived: ${waiver.why}`,
        };
      }
      // an empty list of profiles is a waiver judged for none
      if (waiver.profiles?.length === 0) {
        return {
          ...finding,
          message: `${finding.message}; a waiver judged for no profile names it, and needs a judgement for ${frame.profile.name} input`,
        };
      }
      const judged = waiver.profiles?.join(" and ") ?? rules.movedFrom;
      return {
        ...finding,
        message: `${finding.message}; a waiver judged for ${judged} input names it, and needs a new judgement for ${frame.profile.name} input`,
      };
    }
    return finding;
  });

  // a waiver that exempts nothing is stale, and is reported so that it gets removed.
  // one for a rule this run never applied says nothing either way
  const applied = new Set([
    "well-formed",
    ...rules.rules.map((rule) => rule.id),
    ...out.map((finding) => finding.rule),
  ]);
  for (const waiver of model.waivers) {
    if (!used.has(waiver) && applied.has(waiver.rule) && judgedFor(waiver, rules, frame.profile)) {
      settled.push({
        rule   : waiver.rule,
        status : "violated",
        tier   : "static",
        subject: waiver.subject,
        message: "a waiver names this subject, and the rule does not report it",
      });
    }
  }
  return settled;
}

/** Tells whether a waiver's reason was judged for the profile a rule set is checked under. */
function judgedFor(waiver: Waiver, rules: RuleSet, profile: Profile): boolean {
  return waiver.profiles === undefined
    ? rules.movedFrom === undefined
    : waiver.profiles.includes(profile.name);
}

/**
 * Lists the predicates a check may have handed to the solver for one finding. A proof is
 * recorded as resting on every invariant that shares state with them, which errs towards
 * withdrawing it.
 */
function consultedBy(frame: Frame, rule: Rule, subject: string): Pred[] {
  const { model } = frame;
  const ofMachine = (id: string): Pred[] => {
    const def = id === undefined ? undefined : model.machines.get(id);
    return def === undefined
      ? []
      : [
          ...(def.when ? [def.when] : []),
          ...def.transitions.flatMap((t) => [
            ...(t.when ? [t.when] : []),
            ...(t.command ? [model.commands.get(t.command)?.requires ?? always] : []),
            // a machine that starts on the same command, ruled out only by the assumptions
            ...(startCommand(t.on) === undefined
              ? []
              : startRivals(model, id, startCommand(t.on)!, frame.profile, frame.assume).assumed),
          ]),
        ];
  };
  const ofChord = (chord: string): Pred[] =>
    [...model.keymaps.values()]
      .filter((keymap) =>
        keymap.bindings.some((binding) => normalizeChord(binding.chord) === chord)
      )
      .flatMap((keymap) => (keymap.when ? [keymap.when] : []));
  const ofCommand = (command: string): Pred[] =>
    model
      .routesTo(command)
      .flatMap((route) =>
        route.via === "hotkey" ? ofChord(normalizeChord(route.chord ?? "")) : []
      );
  const machines = machinesConsulted(frame, rule, subject).flatMap(ofMachine);

  switch (rule.kind) {
    case "no-dead-bindings":
    case "no-borrowed-keys":
    case "consistent-chords":
      return [...model.keymaps.values()].flatMap((keymap) => (keymap.when ? [keymap.when] : []));
    case "press-covered":
      return [...machines, rule.within];
    case "route":
      return [...ofCommand(subject), ...machines];
    case "consistent-via":
      return [
        ...model.implementations
          .filter((impl) => impl.protocol.name === rule.protocol)
          .flatMap((impl) => ofCommand(impl.actions[rule.action] ?? "")),
        ...machines,
      ];
    default:
      return machines;
  }
}

/** Lists the ids of the machines a check may have judged for one finding. */
function machinesConsulted(frame: Frame, rule: Rule, subject: string): string[] {
  const { model } = frame;
  const ofCommand = (command: string): string[] =>
    model
      .routesTo(command)
      .flatMap((route) =>
        route.via === "gesture"
          ? (model.surfaces.get(route.node ?? "")?.machines ??
            (route.machine === undefined ? [] : [route.machine]))
          : []
      );
  switch (rule.kind) {
    case "machines-sound":
    case "quiet-press": {
      // a subject names one machine, as its id alone or followed by `: `, or names them all
      const ids = [...model.machines.keys()];
      const own = ids
        .filter((id) => subject === id || subject.startsWith(`${id}: `))
        .sort((a, b) => b.length - a.length)[0];
      return own === undefined ? ids : [own];
    }
    case "press-covered":
      return [...(model.surfaces.get(subject)?.machines ?? [])];
    case "route":
      return ofCommand(subject);
    case "consistent-via":
      return model.implementations
        .filter((impl) => impl.protocol.name === rule.protocol)
        .flatMap((impl) => ofCommand(impl.actions[rule.action] ?? ""));
    default:
      return [];
  }
}

/**
 * Names the handler declarations a finding may rest on: those of the machines whose paths the
 * check walked. A check of a press alone walks no path.
 */
function handlerClaims(frame: Frame, rule: Rule, subject: string): string[] {
  if (rule.kind === "press-covered") {
    return [];
  }
  return machinesConsulted(frame, rule, subject).flatMap((id) => {
    const def = frame.model.machines.get(id);
    const used = new Set(def?.transitions.flatMap((t) => (t.does === undefined ? [] : [t.does])));
    return Object.keys(def?.writes ?? {})
      .filter((name) => used.has(name))
      .map((name) => handlerWritesId(id, name));
  });
}

/**
 * Names the command declarations a finding may rest on: those of the consulted machines. A route,
 * a consistent-via and a quiet-press check name the ones their verdict used themselves.
 */
function commandClaims(frame: Frame, rule: Rule, subject: string): string[] {
  switch (rule.kind) {
    case "press-covered":
    case "route":
    case "consistent-via":
    case "quiet-press":
      return [];
    default:
      return commandClaimsOf(frame.model, machinesConsulted(frame, rule, subject));
  }
}

function predTextOf(rule: Rule): string | undefined {
  return rule.kind === "invariant" ? predText(rule.holds) : undefined;
}

export function count(findings: readonly Finding[], status: Status): number {
  return findings.filter((finding) => finding.status === status).length;
}

/** Renders findings as text, with the violations first. */
export function reportText(findings: readonly Finding[]): string {
  const order: Status[] = ["violated", "unverified", "waived", "observed", "proved"];
  const lines: string[] = [];
  for (const status of order) {
    const group = findings.filter((finding) => finding.status === status);
    if (group.length === 0) {
      continue;
    }
    lines.push(`${status} (${group.length})`);
    for (const finding of group) {
      const given = finding.given?.length ? ` (given ${finding.given.join(", ")})` : "";
      lines.push(
        `  [${finding.tier}] ${finding.rule}: ${finding.subject}: ${finding.message}${given}`
      );
    }
  }
  return lines.join("\n");
}
