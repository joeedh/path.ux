import { judgeBindings, normalizeChord } from "./keys";
import {
  commandReachable,
  DESKTOP,
  firingRows,
  hasEvent,
  machineIssues,
  transitionText,
  type Profile,
  type Verdict,
} from "./machine";
import {
  implId,
  type CommandSelector,
  type Definition,
  type Implementation,
  type Model,
  type RouteDef,
  type Rule,
  type Snapshot,
  type Waiver,
} from "./model";
import {
  always,
  and,
  eq,
  evalPred,
  evalRecorded,
  never,
  not,
  or,
  predText,
  type Pred,
  type Term,
} from "./predicate";
import { implies, relevantTo, satisfiable, witnessText } from "./solve";
import { QuietPressTrace } from "./library";
import { traceFindings, type TraceEvent } from "./trace";
import { checkTraceRule, evalTraceRule } from "./trace_rules";
import { typeText, validateValue, type StateType } from "./types";

/**
 * The outcome of one check. `proved` holds in every state and needed no running app. `observed`
 * holds on the evidence supplied and is not a proof. `unverified` could not be decided. `waived`
 * is a violation the application exempted itself from, with a reason.
 */
export type Status = "proved" | "observed" | "violated" | "unverified" | "waived";

export type Tier = "static" | "snapshot" | "trace";

export interface Finding {
  readonly rule: string;
  readonly status: Status;
  readonly tier: Tier;
  /** The command, node, term or scope the finding is about. */
  readonly subject: string;
  readonly message: string;
  /** The ids of the invariants a proof rests on. The proof is only as good as they are. */
  readonly given?: readonly string[];
}

/** Rules as data, plus the input platform they are checked under. */
export interface RuleSet {
  readonly name: string;
  readonly rules: readonly Rule[];
  readonly profile?: Profile;
  /** The application's waivers, which a transformation lists for a new judgement. */
  readonly waivers?: readonly Waiver[];
  /** The profile a transformation moved the set from. */
  readonly movedFrom?: string;
}

export interface Evidence {
  readonly snapshot?: Snapshot;
  readonly trace?: readonly TraceEvent[];
}

/** Pairs an invariant in use as an assumption with the rule it came from. */
interface Assumption {
  readonly id: string;
  readonly pred: Pred;
}

/** What every rule is checked against. */
interface Frame {
  readonly model: Model;
  readonly profile: Profile;
  readonly assumptions: readonly Assumption[];
  readonly assume: readonly Pred[];
  readonly evidence: Evidence;
}

/** Names the assumptions of the profile, which a trace tests like an invariant. */
function profileId(profile: Profile): string {
  return `profile:${profile.name}`;
}

/**
 * Names the invariants and the profile assumptions that bear on a question, so that a proof can
 * say what it rests on.
 */
function restsOn(frame: Frame, preds: readonly Pred[]): string[] {
  const used = new Set(relevantTo(preds, [...frame.assume, ...frame.profile.assume]));
  const ids = frame.assumptions.filter((entry) => used.has(entry.pred)).map((entry) => entry.id);
  return frame.profile.assume.some((pred) => used.has(pred))
    ? [...ids, profileId(frame.profile)]
    : ids;
}

/** States a definition as a predicate: the term is true exactly when its predicate holds. */
function definitionPred(definition: Definition): Pred {
  const { term, is } = definition;
  return or(and(eq(term, true), is), and(eq(term, false), not(is)));
}

/** Tests each definition against a snapshot, as an invariant is tested. */
function definitionsInSnapshot(model: Model, snapshot: Snapshot): Finding[] {
  return model.definitions.flatMap((definition): Finding[] => {
    const ok = evalRecorded(definitionPred(definition), snapshot.values);
    if (ok === undefined) {
      return [];
    }
    const { term, is } = definition;
    return [
      {
        rule   : `definition:${term.path}`,
        status : ok ? "observed" : "violated",
        tier   : "snapshot",
        subject: term.path,
        message: ok
          ? `agrees with ${predText(is)} in this snapshot`
          : `is ${String(snapshot.values.get(term))} in this snapshot, and ${predText(is)} disagrees`,
      },
    ];
  });
}

/** Tests the profile's assumptions on the facts of every recorded input that has facts. */
function profileInTrace(profile: Profile, trace: readonly TraceEvent[]): Finding[] {
  if (profile.assume.length === 0) {
    return [];
  }
  const rule = profileId(profile);
  const out: Finding[] = [];
  let checked = 0;
  trace.forEach((event, i) => {
    for (const pred of profile.assume) {
      const ok = evalRecorded(pred, event.facts);
      checked += ok === undefined ? 0 : 1;
      if (ok === false) {
        out.push({
          rule,
          status : "violated",
          tier   : "trace",
          subject: `input ${i} (${event.input})`,
          message: `${predText(pred)} does not hold of the input's facts`,
        });
      }
    }
  });
  if (out.length === 0 && checked > 0) {
    out.push({
      rule,
      status : "observed",
      tier   : "trace",
      subject: profile.name,
      message: `the ${profile.name} profile's assumptions held in each of ${checked} test(s)`,
    });
  }
  return out;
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

function selected(model: Model, selector: CommandSelector): string[] {
  if ("ids" in selector) {
    return [...selector.ids];
  }
  const except = selector.except ?? [];
  return [...model.commands.keys()].filter((id) => !except.includes(id));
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

function checkEnabled(frame: Frame, rule: Extract<Rule, { kind: "enabled" }>): Finding {
  const command = frame.model.commands.get(rule.command);
  const base = { rule: rule.id, subject: rule.command };
  const wanted = rule.expect ? "enabled" : "disabled";

  if (command === undefined) {
    return { ...base, status: "violated", tier: "static", message: "the command is not known" };
  }
  if (satisfiable(rule.when, frame.assume).status === "no") {
    return {
      ...base,
      status : "unverified",
      tier   : "static",
      message: `${predText(rule.when)} can never hold, so the rule says nothing`,
    };
  }

  if (!command.opaque) {
    const requires = command.requires ?? always;
    const goal = rule.expect ? requires : not(requires);
    const proved = { ...base, status: "proved", tier: "static" } as const;
    const message = `${wanted} whenever ${predText(rule.when)}`;
    if (implies(rule.when, goal).status === "holds") {
      return { ...proved, message };
    }
    const result = implies(rule.when, goal, frame.assume);
    if (result.status === "holds") {
      return { ...proved, message, given: restsOn(frame, [rule.when, goal]) };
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
  const snapshot = frame.evidence.snapshot;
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
  // the command's own answer is read, and so is the flag of each drawn node that offers it
  const state = snapshot.commands.get(rule.command);
  const faults: string[] = [];
  if (state === undefined || state.enabled !== rule.expect) {
    faults.push(`not ${wanted} in this snapshot${state?.refusal ? `: ${state.refusal}` : ""}`);
  }
  const offered = [...frame.model.nodes]
    .filter(([, node]) => node.command === rule.command)
    .flatMap(([id]) => {
      const node = snapshot.nodes.get(id);
      return node === undefined || !node.present ? [] : [{ id, node }];
    });
  for (const { id, node } of offered) {
    if (node.enabled !== rule.expect) {
      faults.push(`the node ${id} is not ${wanted}${node.refusal ? `: ${node.refusal}` : ""}`);
    }
  }
  return {
    ...base,
    status : faults.length === 0 ? "observed" : "violated",
    tier   : "snapshot",
    message:
      faults.length === 0
        ? `${wanted} in this snapshot, and on each of ${offered.length} node(s) that offer it`
        : faults.join("; "),
  };
}

/** Says when a machine listed before `machine` on a surface takes an event in its start state. */
function takenFirst(model: Model, surface: string | undefined, machine: string) {
  const ids = model.surfaces.get(surface ?? "")?.machines ?? [];
  const before = ids.slice(0, Math.max(0, ids.indexOf(machine)));
  return (event: string): Pred =>
    or(
      ...before.flatMap((id) => {
        const def = model.machines.get(id);
        const guards = (def?.transitions ?? [])
          .filter((t) => t.from === def?.initial && t.on === event)
          .map((t) => t.when ?? always);
        return guards.length === 0 ? [] : [and(def?.when ?? always, or(...guards))];
      })
    );
}

/**
 * Tells whether a route exists on the platform a rule set is checked under. A hotkey needs key
 * events, a button or a menu row needs a press, and a gesture needs a row that can still fire.
 */
function routeWorks(frame: Frame, route: RouteDef, from?: string): Verdict {
  const { model, profile } = frame;
  switch (route.via) {
    case "hotkey": {
      const chord = normalizeChord(route.chord ?? "");
      if (!hasEvent(profile, `key:${chord}`)) {
        return "no";
      }
      // a binding that an earlier keymap always takes is no way to run the command
      const scopes = from === undefined ? [...model.chains.keys()] : [from];
      const verdicts = scopes.flatMap((scope) =>
        judgeBindings(model, scope, frame.assume)
          .filter(
            ({ candidate }) =>
              candidate.keymap === route.keymap &&
              candidate.command === route.command &&
              candidate.chord === chord
          )
          .map((entry) => entry.verdict)
      );
      return verdicts.includes("live") ? "yes" : verdicts.includes("unknown") ? "unknown" : "no";
    }
    case "gesture": {
      const def = route.machine === undefined ? undefined : model.machines.get(route.machine);
      return def === undefined
        ? "no"
        : commandReachable(
            def,
            route.command,
            profile,
            frame.assume,
            takenFirst(model, route.node, def.id)
          );
    }
    default:
      return hasEvent(profile, "press") && canOpen(model, route.scope) ? "yes" : "no";
  }
}

/** Tells whether a scope can be brought up: any scope but a popup that no control opens. */
function canOpen(model: Model, scopeId: string, seen: readonly string[] = []): boolean {
  if (model.scopes.get(scopeId)?.kind !== "popup") {
    return true;
  }
  return (
    !seen.includes(scopeId) &&
    [...model.nodes.values()].some(
      (node) => node.opens === scopeId && canOpen(model, node.scope, [...seen, scopeId])
    )
  );
}

function checkRoute(frame: Frame, rule: Extract<Rule, { kind: "route" }>): Finding[] {
  const { model, profile } = frame;
  return selected(model, rule.commands).map((id): Finding => {
    const routes = model
      .routesTo(id)
      .filter((route) => rule.scope === undefined || model.reaches(rule.scope, route.scope));
    const verdicts = routes.map((route) => routeWorks(frame, route, rule.scope));
    const working = routes.filter((_, i) => verdicts[i] === "yes");
    const undecided = routes.filter((_, i) => verdicts[i] === "unknown");
    const ok = working.some((route) => rule.anyOf.includes(route.via));
    const doubt = undecided.some((route) => rule.anyOf.includes(route.via));
    const have = [...new Set(working.map((route) => route.via))].join(", ") || "none";
    const lost = routes.length - working.length - undecided.length;
    const where = rule.scope === undefined ? "" : ` from ${rule.scope}`;
    if (!ok && doubt) {
      return {
        rule   : rule.id,
        status : "unverified",
        tier   : "static",
        subject: id,
        message: `could not decide whether a route${where} by ${rule.anyOf.join(" or ")} works; has ${have}`,
      };
    }
    return {
      rule   : rule.id,
      status : ok ? "proved" : "violated",
      tier   : "static",
      subject: id,
      message: ok
        ? `reachable${where} by ${have}`
        : `needs a route${where} by ${rule.anyOf.join(" or ")}; has ${have}${
            lost > 0 ? `, and ${lost} route(s) that never work with ${profile.name} input` : ""
          }`,
    };
  });
}

function checkDeadBindings(
  frame: Frame,
  rule: Extract<Rule, { kind: "no-dead-bindings" }>
): Finding[] {
  const out: Finding[] = [];
  for (const chain of frame.model.chains.values()) {
    const verdicts = judgeBindings(frame.model, chain.scope, frame.assume).filter(
      (entry) => entry.candidate.borrowedFrom === undefined
    );
    for (const { candidate, verdict, hiddenBy, reason } of verdicts) {
      const subject = `${chain.scope}: ${candidate.chord}`;
      if (verdict === "dead") {
        const by =
          hiddenBy.length === 0
            ? "the keymap's condition can never hold"
            : `${hiddenBy
                .map((other) => `keymap ${other.keymap} binds ${other.chord} to ${other.command}`)
                .join(", and ")} first`;
        out.push({
          rule  : rule.id,
          status: "violated",
          tier  : "static",
          subject,
          message: `${candidate.command} in keymap ${candidate.keymap} can never run: ${by}`,
        });
      } else if (verdict === "unknown") {
        out.push({
          rule  : rule.id,
          status: "unverified",
          tier  : "static",
          subject,
          message: `could not decide whether ${candidate.command} in keymap ${candidate.keymap} can run: ${reason}`,
        });
      }
    }
    if (verdicts.every((entry) => entry.verdict === "live")) {
      out.push({
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: chain.scope,
        message: `each of ${verdicts.length} binding(s) reachable from ${chain.scope} can run`,
      });
    }
  }
  return out;
}

function checkBorrowedKeys(
  frame: Frame,
  rule: Extract<Rule, { kind: "no-borrowed-keys" }>
): Finding[] {
  const out: Finding[] = [];
  for (const chain of frame.model.chains.values()) {
    const borrowed = judgeBindings(frame.model, chain.scope, frame.assume).filter(
      (entry) => entry.candidate.borrowedFrom !== undefined && entry.verdict !== "dead"
    );
    for (const { candidate, verdict } of borrowed) {
      const runs = `${candidate.chord} pressed in ${chain.scope} runs ${candidate.command} from the keymap of ${candidate.borrowedFrom}`;
      out.push({
        rule   : rule.id,
        status : verdict === "live" ? "violated" : "unverified",
        tier   : "static",
        subject: `${chain.scope}: ${candidate.chord}`,
        message: verdict === "live" ? runs : `could not decide whether ${runs}`,
      });
    }
    if (borrowed.length === 0) {
      out.push({
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: chain.scope,
        message: `no key pressed in ${chain.scope} reaches another editor's keymap`,
      });
    }
  }
  return out;
}

function checkConsistentChords(
  frame: Frame,
  rule: Extract<Rule, { kind: "consistent-chords" }>
): Finding[] {
  const chordsByScope = new Map<string, string>();
  let undecided = false;
  for (const impl of frame.model.implementations) {
    const command = impl.actions[rule.action];
    if (impl.protocol.name !== rule.protocol || command === undefined) {
      continue;
    }
    // only a binding that can run from the editor counts as the editor's key for the action
    const entries = judgeBindings(frame.model, impl.scope, frame.assume)
      .filter((entry) => entry.verdict !== "dead" && entry.candidate.borrowedFrom === undefined)
      .filter((entry) => entry.candidate.command === command)
      .filter((entry) => hasEvent(frame.profile, `key:${entry.candidate.chord}`));
    undecided ||= entries.some((entry) => entry.verdict === "unknown");
    const chords = entries.map((entry) => entry.candidate.chord).sort();
    chordsByScope.set(implId(impl), [...new Set(chords)].join(", ") || "(no hotkey)");
  }

  const distinct = new Set(chordsByScope.values());
  const subject = `${rule.protocol}.${rule.action}`;
  if (undecided) {
    return [
      {
        rule  : rule.id,
        status: "unverified",
        tier  : "static",
        subject,
        message: "could not decide whether some of the editors' bindings can run",
      },
    ];
  }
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

function checkConsistentVia(
  frame: Frame,
  rule: Extract<Rule, { kind: "consistent-via" }>
): Finding[] {
  const { model } = frame;
  const viasByScope = new Map<string, Set<string>>();
  // the routes that work, plus those that could not be decided
  const maybeByScope = new Map<string, Set<string>>();
  for (const impl of model.implementations) {
    const command = impl.actions[rule.action];
    if (impl.protocol.name !== rule.protocol || command === undefined) {
      continue;
    }
    const judged = model
      .routesTo(command)
      .filter((route) => model.reaches(impl.scope, route.scope))
      .map((route) => ({ via: route.via, works: routeWorks(frame, route, impl.scope) }));
    const vias = (allowed: readonly Verdict[]) =>
      new Set(judged.filter((entry) => allowed.includes(entry.works)).map((entry) => entry.via));
    viasByScope.set(implId(impl), vias(["yes"]));
    maybeByScope.set(implId(impl), vias(["yes", "unknown"]));
  }

  const commonOf = (sets: Set<string>[]) =>
    [...(sets[0] ?? [])].filter((via) => sets.every((vias) => vias.has(via)));
  const all = [...viasByScope.values()];
  const common = commonOf(all);
  const subject = `${rule.protocol}.${rule.action}`;
  const base = { rule: rule.id, tier: "static", subject } as const;
  if (all.length > 0 && common.length === 0 && commonOf([...maybeByScope.values()]).length > 0) {
    return [
      {
        ...base,
        status : "unverified",
        message: "could not decide whether the editors share a kind of route",
      },
    ];
  }
  if (all.length === 0 || common.length > 0) {
    return [
      {
        ...base,
        status : "proved",
        message: `${all.length} editor(s) all offer it by ${common.join(", ") || "(none)"}`,
      },
    ];
  }
  const detail = [...viasByScope]
    .map(([scope, vias]) => `${scope}: ${[...vias].join(", ") || "no route"}`)
    .join("; ");
  return [{ ...base, status: "violated", message: `editors share no kind of route: ${detail}` }];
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

/**
 * A press that changes something leaves nothing to call off. A row that runs a command on the
 * press is a violation as written. A row that runs a handler is judged from a trace, since only
 * running it shows whether the handler changes declared state.
 */
function checkQuietPress(frame: Frame, rule: Extract<Rule, { kind: "quiet-press" }>): Finding[] {
  const { model, profile, evidence } = frame;
  const out: Finding[] = [];
  // the half a trace decides is a trace rule from the library, reported in this rule's words.
  // A trace with no press compared says nothing about a handler
  const recorded =
    evidence.trace === undefined
      ? undefined
      : evalTraceRule(model, QuietPressTrace, evidence.trace);
  const presses = recorded?.checked ?? 0;
  for (const def of model.machines.values()) {
    for (const t of firingRows(def, profile, frame.assume)) {
      if (t.on !== "press" || (t.command === undefined && t.does === undefined)) {
        continue;
      }
      const base = { rule: rule.id, tier: "static", subject: `${def.id}: ${transitionText(t)}` };
      if (t.command !== undefined) {
        out.push({
          ...base,
          status : "violated",
          tier   : "static",
          message: `runs ${t.command} on the press itself, so nothing can call it off`,
        });
      } else if (presses === 0) {
        out.push({
          ...base,
          status : "unverified",
          tier   : "static",
          message: `runs the handler ${t.does} on the press, and only a trace shows whether that changes declared state`,
        });
      }
    }
  }
  for (const hit of recorded?.hits ?? []) {
    out.push({
      rule   : rule.id,
      status : "violated",
      tier   : "trace",
      subject: `input ${hit.index} (${hit.event.input})`,
      message: `the press changed ${hit.changed.join(", ")}`,
    });
  }
  if (out.length > 0) {
    return out;
  }
  return [
    presses === 0
      ? {
          rule   : rule.id,
          status : "proved",
          tier   : "static",
          subject: "machines",
          message: "no press row runs a command or a handler",
        }
      : {
          rule   : rule.id,
          status : "observed",
          tier   : "trace",
          subject: "machines",
          message: `${presses} press(es) were recorded, and none changed declared state`,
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

function checkMachines(frame: Frame, rule: Extract<Rule, { kind: "machines-sound" }>): Finding[] {
  const { model, profile } = frame;
  const out: Finding[] = [];
  for (const def of model.machines.values()) {
    const before = out.length;
    const issues = machineIssues(def, profile, frame.assume);
    const inert = issues.filter((issue) => issue.kind === "inert-row").length;
    for (const issue of issues) {
      // a row that only this platform cannot fire is no fault of the table
      if (issue.kind === "inert-row") {
        continue;
      }
      out.push({
        rule   : rule.id,
        status : "violated",
        tier   : "static",
        subject: `${def.id}: ${issue.subject}`,
        message: issue.message,
      });
    }

    // a row that runs a command must not be able to fire while the command refuses, and a row
    // fires only where no earlier row for the same state and event matches
    def.transitions.forEach((t, index) => {
      const command = t.command === undefined ? undefined : model.commands.get(t.command);
      if (t.command === undefined) {
        return;
      }
      const subject = `${def.id}: ${t.from} --${t.on}--> ${t.to}`;
      if (command === undefined) {
        out.push({
          rule  : rule.id,
          status: "violated",
          tier  : "static",
          subject,
          message: `the row runs the unknown command ${t.command}`,
        });
      } else if (command.opaque) {
        out.push({
          rule  : rule.id,
          status: "unverified",
          tier  : "static",
          subject,
          message: `the row runs ${command.id}, whose availability is decided in opaque code`,
        });
      } else {
        const earlier = def.transitions
          .slice(0, index)
          .filter((other) => other.from === t.from && other.on === t.on)
          .map((other) => other.when ?? always);
        const fires = and(def.when ?? always, t.when ?? always, not(or(...earlier)));
        const result = implies(fires, command.requires ?? always, [
          ...profile.assume,
          ...frame.assume,
        ]);
        if (result.status !== "holds") {
          out.push({
            rule  : rule.id,
            status: result.status === "fails" ? "violated" : "unverified",
            tier  : "static",
            subject,
            message:
              result.status === "fails"
                ? `the row can fire while ${command.id} refuses: ${witnessText(result.witness)}`
                : result.reason,
          });
        }
      }
    });

    if (out.length === before) {
      out.push({
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: def.id,
        message: `${def.transitions.length} rows: none is dead, every state is reachable and can return, and every held state can be cancelled with ${profile.name} events${
          inert > 0 ? `; ${inert} row(s) cannot fire with ${profile.name} input` : ""
        }`,
      });
    }
  }
  return out;
}

function checkSurfaces(
  frame: Frame,
  rule: Extract<Rule, { kind: "surfaces-declared" }>
): Finding[] {
  return [...frame.model.surfaces.values()].map((surface): Finding => {
    const base = { rule: rule.id, tier: "static", subject: surface.node } as const;
    if (surface.rawHandlers > 0) {
      return {
        ...base,
        status : "unverified",
        message: `${surface.rawHandlers} pointer handler(s) here are code the model cannot read`,
      };
    }
    if (surface.machines.length === 0) {
      return {
        ...base,
        status : "violated",
        message: "takes pointer input and declares no machine",
      };
    }
    return {
      ...base,
      status : "proved",
      message: `every pointer handler is a declared machine: ${surface.machines.join(" > ")}`,
    };
  });
}

function checkPressCovered(
  frame: Frame,
  rule: Extract<Rule, { kind: "press-covered" }>
): Finding[] {
  const { model, profile } = frame;
  return [...model.surfaces.values()].map((surface): Finding => {
    const handled = surface.machines.map((id) => {
      const def = model.machines.get(id);
      const guards = (def?.transitions ?? [])
        .filter((t) => t.from === def?.initial && t.on === "press")
        .map((t) => t.when ?? always);
      return and(def?.when ?? always, guards.length === 0 ? never : or(...guards));
    });
    const assume = [...profile.assume, ...frame.assume];
    const result = implies(rule.within, handled.length === 0 ? never : or(...handled), assume);
    const base = { rule: rule.id, tier: "static", subject: surface.node } as const;
    // a rule about presses that cannot occur says nothing, as the `enabled` rule does
    if (!hasEvent(profile, "press") || satisfiable(rule.within, assume).status === "no") {
      return {
        ...base,
        status : "unverified",
        message: `no press with ${profile.name} input has ${predText(rule.within)}, so the rule says nothing`,
      };
    }
    if (result.status === "holds") {
      return { ...base, status: "proved", message: "every press has a declared row" };
    }
    if (result.status === "fails") {
      const facts = witnessText(result.witness);
      return {
        ...base,
        status : "violated",
        message: `no declared row takes or ignores a press${facts ? ` with ${facts}` : ""}`,
      };
    }
    return { ...base, status: "unverified", message: result.reason };
  });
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
          return {
            rule  : rule.id,
            status: !result.ok ? "violated" : tier === "static" ? "proved" : "observed",
            tier,
            subject: result.subject,
            message: result.message,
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
      const given = finding.given ?? restsOn(frame, consultedBy(frame, rule, finding.subject));
      out.push(finding.status === "proved" && given.length > 0 ? { ...finding, given } : finding);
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
    out.filter((finding) => finding.status === "violated").map((finding) => finding.rule)
  );
  const used = new Set<Waiver>();
  const settled = out.map((finding): Finding => {
    const lost = finding.given?.find((id) => broken.has(id));
    if (finding.status === "proved" && lost !== undefined) {
      return {
        ...finding,
        status : "unverified",
        message: `${finding.message}, but only given ${lost}, which the evidence breaks`,
      };
    }
    const waiver = model.waivers.find(
      (entry) => entry.rule === finding.rule && entry.subject === finding.subject
    );
    if (finding.status === "violated" && waiver !== undefined) {
      used.add(waiver);
      if (judgedFor(waiver, rules, frame.profile)) {
        return {
          ...finding,
          status : "waived",
          message: `${finding.message}; waived: ${waiver.why}`,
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
  const ofMachine = (id: string | undefined): Pred[] => {
    const def = id === undefined ? undefined : model.machines.get(id);
    return def === undefined
      ? []
      : [
          ...(def.when ? [def.when] : []),
          ...def.transitions.flatMap((t) => [
            ...(t.when ? [t.when] : []),
            ...(t.command ? [model.commands.get(t.command)?.requires ?? always] : []),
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
        route.via === "hotkey"
          ? ofChord(normalizeChord(route.chord ?? ""))
          : route.via === "gesture"
            ? (model.surfaces.get(route.node ?? "")?.machines ?? [route.machine]).flatMap(ofMachine)
            : []
      );

  switch (rule.kind) {
    case "no-dead-bindings":
    case "no-borrowed-keys":
    case "consistent-chords":
      return [...model.keymaps.values()].flatMap((keymap) => (keymap.when ? [keymap.when] : []));
    case "machines-sound":
    case "quiet-press": {
      // a subject names one machine, as its id alone or followed by `: `, or names them all
      const ids = [...model.machines.keys()];
      const own = ids
        .filter((id) => subject === id || subject.startsWith(`${id}: `))
        .sort((a, b) => b.length - a.length)[0];
      return own === undefined ? ids.flatMap(ofMachine) : ofMachine(own);
    }
    case "press-covered":
      return [...(model.surfaces.get(subject)?.machines ?? []).flatMap(ofMachine), rule.within];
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
