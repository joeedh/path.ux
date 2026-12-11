import { type Finding } from "./check";
import {
  type EventPattern,
  type Model,
  type Rule,
  type StepPattern,
  type TermSelector,
} from "./model";
import { evalRecorded, predText, termsOf, type Term } from "./predicate";
import { type TraceEvent, type TraceState } from "./trace";
import { outcomeUnread, unknownTaker } from "./trace_forms";
import { markSettling, openAfter, openBefore } from "./trace_settle";
import { canonical } from "./trace_values";
import { asSeenBy, instancedScope, unknownInstance, unsureWrites } from "./instances";
import {
  declaredWrites,
  rowHandler,
  UNKNOWN_TAKER,
  UNNAMED_ROW,
  unknownTakerText,
  writesMatch,
} from "./trace_writes";

export type TraceRule = Extract<Rule, { kind: "trace" }>;

/** One recorded input at which a trace rule's state did not keep its value. */
export interface TraceHit {
  readonly index: number;
  readonly event: TraceEvent;
  /** The machine or command the rule was being checked for. */
  readonly subject?: string;
  readonly changed: readonly string[];
  /** True when the state after the input did not satisfy what the rule ensures. */
  readonly broke: boolean;
  /** The input whose state the values were compared with, when the rule names a mark. */
  readonly since?: number;
  /** The handler that ran with the input's command, whose declared writes were left out too. */
  readonly handler?: string;
}

/** One recorded input whose change the rule cannot attribute to the command it checks. */
export interface Unattributed {
  readonly index: number;
  readonly event: TraceEvent;
  readonly subject?: string;
  /**
   * The handler of the row that fired, which declares no writes; `UNNAMED_ROW` when the trace
   * names no row; `UNKNOWN_TAKER` when an input with no command was taken by something whose
   * writes are not known; or `NO_INSTANCE` when the input names no instance and that is the
   * only reason.
   */
  readonly handler: string;
  /** True when the input names no instance as well as having a handler whose writes are not known. */
  readonly noInstance?: true;
  readonly changed: readonly string[];
  /** The input whose state the values were compared with, when the rule names a mark. */
  readonly since?: number;
}

export interface TraceRuleResult {
  /** Counts the inputs that matched and were compared. */
  readonly checked: number;
  /** Counts the inputs that matched while there was nothing to compare them with. */
  readonly uncompared: number;
  /**
   * Counts the inputs, among the uncompared ones, whose `at` pattern reads a term the trace did
   * not record, so that whether they match is unknown.
   */
  readonly unmatched: number;
  /** The kept terms that the trace holds no value for, so that no input could be compared. */
  readonly unrecorded: readonly string[];
  readonly hits: readonly TraceHit[];
  readonly unattributed: readonly Unattributed[];
  /** The matching inputs not compared because a state the rule reads had not settled, and why. */
  readonly unsettled: readonly {
    readonly index: number;
    readonly event: TraceEvent;
    readonly subject?: string;
    readonly why: string;
  }[];
  /**
   * Names a machine with several copies whose step took a mark that a check on another machine
   * reads, so that which copy's mark applies is not known.
   */
  readonly ambiguous?: string;
}

function stepMatches(model: Model, pattern: StepPattern, event: TraceEvent): boolean {
  const step = event.step;
  if (step === undefined) {
    return false;
  }
  if (pattern.machine !== undefined && pattern.machine !== step.machine) {
    return false;
  }
  if (pattern.on !== undefined && pattern.on !== step.on) {
    return false;
  }
  const def = model.machines.get(step.machine);
  if (pattern.restores !== undefined) {
    if ((def?.transitions[step.row]?.restores === true) !== pattern.restores) {
      return false;
    }
  }
  if (pattern.from === undefined && pattern.to === undefined) {
    return true;
  }
  // which side of the start state a step is on cannot be said of an undeclared machine
  if (def === undefined) {
    return false;
  }
  const side = (state: string) => (state === def.initial ? "start" : "away");
  return (
    (pattern.from === undefined || pattern.from === side(step.from)) &&
    (pattern.to === undefined || pattern.to === side(step.to))
  );
}

/**
 * Why whether an input matches the outcome a pattern asks for is not known: the trace leaves its
 * outcome unread, or, for `refusedOrUntaken`, does not say what took an input with no command.
 */
function quietUnread(pattern: EventPattern, event: TraceEvent): string | undefined {
  const unread = outcomeUnread(event);
  if (unread !== undefined) {
    return `${unread}, so whether it ran is not said`;
  }
  const untold = event.command === undefined ? unknownTaker(event) : undefined;
  return pattern.refusedOrUntaken === true && untold !== undefined
    ? `${untold}, so whether anything took it is not said`
    : undefined;
}

/**
 * Tells whether an input matches a pattern. Returns undefined when the rest of the pattern
 * matches and a predicate reads a term the state does not hold, so that the answer is unknown.
 */
function eventMatches(model: Model, pattern: EventPattern, event: TraceEvent): boolean | undefined {
  if (pattern.step !== undefined && !stepMatches(model, pattern.step, event)) {
    return false;
  }
  if (pattern.command !== undefined && pattern.command !== event.command) {
    return false;
  }
  // an input whose writes are not known matches a pattern on them unknowably
  if (pattern.writes !== undefined) {
    const writes = writesMatch(model, pattern.writes, event);
    if (writes !== true) {
      const rest = eventMatches(model, { ...pattern, writes: undefined }, event);
      return writes === false || rest === false ? false : undefined;
    }
  }
  // an input whose outcome the trace leaves unread matches a pattern on it unknowably
  const onOutcome = pattern.ran !== undefined || pattern.refusedOrUntaken === true;
  if (onOutcome && quietUnread(pattern, event) !== undefined) {
    const rest = { ...pattern, ran: undefined, refusedOrUntaken: undefined };
    return eventMatches(model, rest, event) === false ? false : undefined;
  }
  if (pattern.ran !== undefined && pattern.ran !== event.ran) {
    return false;
  }
  // a refusal is held whatever taker the record names; a taker with no command is held elsewhere
  const refused = event.command !== undefined && !event.ran;
  const untaken = event.takenBy === "nothing" && !event.ran;
  if (pattern.refusedOrUntaken === true && !refused && !untaken) {
    return false;
  }
  // a fact belongs to the input, so a predicate on either side may read it
  const before =
    pattern.before === undefined
      ? true
      : evalRecorded(pattern.before, event.facts, event.before.values);
  const after =
    pattern.after === undefined
      ? true
      : evalRecorded(pattern.after, event.facts, event.after.values);
  if (before === false || after === false) {
    return false;
  }
  return before === undefined || after === undefined ? undefined : true;
}

/** Stands for a mark that may or may not have been taken or cleared, so nothing is compared with it. */
const UNKNOWN_MARK = { unknown: true } as const;

// a mark keeps why its state may still have been moving, when it was
type Mark =
  | { readonly state: TraceState; readonly index: number; readonly open?: string }
  | typeof UNKNOWN_MARK;

/** Lists the surfaces that list a machine, once for each time a surface lists it. */
export function surfacesOf(model: Model, machine: string): string[] {
  return [...model.surfaces.values()].flatMap((surface) =>
    surface.machines.filter((id) => id === machine).map(() => surface.node)
  );
}

/**
 * Names a copy of a machine, as the machine and its surface, and the instance on a surface of an
 * instanced scope. Without a surface it names the machine's only copy. Undefined means the copy
 * cannot be told: no surface is given and the model lists the machine on several, the one surface
 * lists it twice, or the surface is in an instanced scope and no instance is given.
 */
export function copyOf(
  model: Model,
  machine: string,
  surface?: string,
  instance?: string
): string | undefined {
  const on = surfacesOf(model, machine);
  const node = surface ?? (on.length > 1 ? undefined : (on[0] ?? ""));
  if (node === undefined || on.filter((other) => other === node).length > 1) {
    return undefined;
  }
  const scope = model.surfaces.get(node)?.scope;
  if (scope === undefined || instancedScope(model, scope) === undefined) {
    return `${machine}@${node}`;
  }
  return instance === undefined ? undefined : `${machine}@${node}#${instance}`;
}

/**
 * Names the surface of a step when the model does not list the step's declared machine on it. Such
 * a step is a malformed record: it names no copy of the machine the model has.
 */
export function straySurface(model: Model, event: TraceEvent): string | undefined {
  const step = event.step;
  return step?.surface !== undefined &&
    model.machines.has(step.machine) &&
    !surfacesOf(model, step.machine).includes(step.surface)
    ? step.surface
    : undefined;
}

/** Says why a step on a surface that does not list its machine is not read. */
export function strayText(machine: string, surface: string): string {
  return `the step of ${machine} names ${surface}, which the model does not list ${machine} on, so the record is malformed`;
}

/** Finds the first malformed step of each machine, as `straySurface` judges it. */
export function strayFrom(
  model: Model,
  trace: readonly TraceEvent[]
): Map<string, { readonly index: number; readonly surface: string }> {
  const out = new Map<string, { readonly index: number; readonly surface: string }>();
  trace.forEach((event, index) => {
    const surface = straySurface(model, event);
    if (surface !== undefined && !out.has(event.step!.machine)) {
      out.set(event.step!.machine, { index, surface });
    }
  });
  return out;
}

/** Ties a pattern to the machine or the command a rule is being checked for. */
function bound(pattern: EventPattern, rule: TraceRule, subject: string | undefined): EventPattern {
  if (subject === undefined) {
    return pattern;
  }
  if (rule.each === "machine") {
    // every pattern of such a rule speaks about a step of that machine
    return { ...pattern, step: { ...pattern.step, machine: pattern.step?.machine ?? subject } };
  }
  return { ...pattern, command: pattern.command ?? subject };
}

const usesWrites = (keeps: TermSelector | undefined) =>
  keeps !== undefined && "all" in keeps && keeps.exceptWrites === true;

function subjectsOf(model: Model, rule: TraceRule): (string | undefined)[] {
  // a rule that names its machine or command is about that one, and is checked once
  if (rule.each === "machine") {
    return rule.at.step?.machine === undefined
      ? [...model.machines.keys()]
      : [rule.at.step.machine];
  }
  if (rule.each === "command") {
    if (rule.at.command !== undefined) {
      return [rule.at.command];
    }
    return [...model.commands.values()]
      .filter((command) => !usesWrites(rule.keeps) || command.writes !== undefined)
      .map((command) => command.id);
  }
  return [undefined];
}

/** Stands for an input that names no instance, which an unattributed change names as its cause. */
export const NO_INSTANCE = "\u0000instance";

/** Tells whether an input's command refused it: it names a command that did not run, as read. */
export function refusedInput(event: TraceEvent): boolean {
  return event.command !== undefined && !event.ran && outcomeUnread(event) === undefined;
}

/** Says that an input's command refused it, with the refusal the trace records. */
export function refusedText(event: TraceEvent): string {
  const why = event.refusal === undefined ? "" : ` (${JSON.stringify(event.refusal)})`;
  return `${event.command} refused it${why}`;
}

/** Adds to `paths` every term defined over one of them, and every term defined over those. */
function withDerived(model: Model, paths: readonly string[]): Set<string> {
  const out = new Set(paths);
  let grew = out.size > 0;
  while (grew) {
    grew = false;
    for (const definition of model.definitions) {
      const over = termsOf(definition.is).some((term) => out.has(term.path));
      if (over && !out.has(definition.term.path)) {
        out.add(definition.term.path);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Compares the kept state of two recorded states. `changed` lists the paths whose values differ.
 * `missing` lists the kept terms one of the states holds no value for, and `undeclared` means
 * the rule leaves out the writes of a command that does not declare them. Neither of those two
 * compares anything, and neither does a selection that keeps no term. Leaving out a command's
 * writes leaves out those of the row's handler too, and with no command those of what took the
 * input. `unattributed` names a handler, or a taker, whose writes are not known while something
 * outside the known writes changed, with `noInstance` when the input names no instance as well.
 * `untold` lists the changed copies of a left-out term, any of which may be the own instance of an
 * input naming none; `changed` then holds the other changes.
 */
function differing(
  model: Model,
  keeps: TermSelector,
  event: TraceEvent,
  earlier: TraceState
):
  | { readonly changed: string[]; readonly handler?: string; readonly untold?: string[] }
  | { readonly missing: string[] }
  | { readonly undeclared: true }
  | { readonly unattributed: string; readonly changed: string[]; readonly noInstance?: true }
  | { readonly empty: true } {
  // a mark taken at another instance's input is read as this input's instance sees it
  const from = asSeenBy(earlier, event.after);
  let terms: Term[];
  let unknownHandler: string | undefined;
  let handler: string | undefined;
  // the copies of left-out terms, any of which may be the input's own when it names no instance
  let unsure = new Set<string>();
  if ("terms" in keeps) {
    terms = [...keeps.terms];
  } else {
    const leftOut: Term[] = [];
    if (keeps.exceptWrites === true) {
      const declared = declaredWrites(model, event);
      if ("undeclared" in declared) {
        return { undeclared: true };
      }
      ({ handler, unknownHandler } = declared);
      leftOut.push(...declared.terms);
    }
    if (keeps.exceptDerived === true) {
      leftOut.push(...model.definitions.map((definition) => definition.term));
    }
    // left-out terms, and a refusal's writes at a refused input, take what is derived from them;
    // the plain path is the input's own instance, and another instance's copy has its own path
    const refusal = refusedInput(event) ? model.refusalWrites : [];
    const left = [...(keeps.except ?? []), ...refusal];
    const derived = withDerived(
      model,
      left.map((term) => term.path)
    );
    leftOut.push(
      ...left,
      ...model.definitions
        .filter((definition) => derived.has(definition.term.path))
        .map((definition) => definition.term)
    );
    const skip = new Set(leftOut.map((term) => term.path));
    unsure = unsureWrites(event, leftOut);
    // every bound state is expected, along with whatever either state recorded; where the states
    // record instances, a state of an instance is expected only as those instances
    const split = (from.instances ?? []).length + (event.after.instances ?? []).length > 0;
    const bound = [...model.bindings.keys()].filter(
      (term) => !term.fact && (term.instanceOf === undefined || !split)
    );
    terms = [...new Set([...bound, ...from.values.keys(), ...event.after.values.keys()])].filter(
      (term) => !skip.has(term.path)
    );
  }
  const missing = terms.filter((term) => !from.values.has(term) || !event.after.values.has(term));
  if (missing.length > 0) {
    return { missing: missing.map((term) => term.path) };
  }
  if (terms.length === 0) {
    return { empty: true };
  }
  const differs = (term: Term) =>
    canonical(term, event.after.values.get(term)) !== canonical(term, from.values.get(term));
  const changed = terms.filter(differs).map((term) => term.path);
  const untold = changed.filter((path) => unsure.has(path));
  // with a handler whose writes are not known, no change is certain
  if (unknownHandler !== undefined && changed.length > 0) {
    return {
      unattributed: unknownHandler,
      changed,
      ...(untold.length === 0 ? {} : { noInstance: true as const }),
    };
  }
  // a change outside every copy of a left-out term is certain beside an unsure one
  const certain = changed.filter((path) => !unsure.has(path));
  return {
    changed: certain,
    ...(handler === undefined ? {} : { handler }),
    ...(untold.length === 0 ? {} : { untold }),
  };
}

/** Runs one trace rule over a recorded trace and lists the inputs that break it. */
export function evalTraceRule(
  model: Model,
  rule: TraceRule,
  given: readonly TraceEvent[]
): TraceRuleResult {
  const trace = markSettling(given);
  const unsettled: TraceRuleResult["unsettled"][number][] = [];
  // a pattern that reads the state after an input that had not settled matches unknowably
  const settledMatch = (pattern: EventPattern, event: TraceEvent) =>
    pattern.after === undefined || openAfter(event) === undefined
      ? eventMatches(model, pattern, event)
      : eventMatches(model, { ...pattern, after: undefined }, event) === false
        ? false
        : undefined;
  let checked = 0;
  let uncompared = 0;
  let unmatched = 0;
  const hits: TraceHit[] = [];
  const unattributed: Unattributed[] = [];
  const unrecorded = new Set<string>();
  let ambiguous: string | undefined;

  for (const subject of subjectsOf(model, rule)) {
    const at = bound(rule.at, rule, subject);
    const since = rule.since === undefined ? undefined : bound(rule.since.event, rule, subject);
    const until =
      rule.since?.until === undefined ? undefined : bound(rule.since.until, rule, subject);
    // when both patterns speak about steps of one machine, each copy of it keeps a mark of its
    // own. A step whose copy cannot be told leaves every mark unknown until its copy marks again
    const perCopy = since?.step?.machine !== undefined && since.step.machine === at.step?.machine;
    const marks = new Map<string, Mark | null>();
    let poisoned = false;
    const keyOf = (event: TraceEvent): string | undefined =>
      !perCopy
        ? ""
        : event.step === undefined
          ? undefined
          : copyOf(model, event.step.machine, event.step.surface, event.instance);
    const markOf = (key: string | undefined): Mark | undefined => {
      const entry = key === undefined ? UNKNOWN_MARK : marks.get(key);
      return entry === undefined ? (poisoned ? UNKNOWN_MARK : undefined) : (entry ?? undefined);
    };
    const setMark = (key: string | undefined, mark: Mark | undefined) => {
      if (key !== undefined) {
        marks.set(key, mark ?? null);
        return;
      }
      poisoned = true;
      for (const other of marks.keys()) {
        marks.set(other, UNKNOWN_MARK);
      }
    };
    // a mark pattern that cannot be read leaves the mark unknown until a readable one matches
    const remark = (
      matched: boolean | undefined,
      state: TraceState,
      index: number,
      key: string | undefined,
      open: string | undefined
    ) => {
      // one mark for the rule, taken by one of several copies, is not known to be the right one
      const marker = trace[index].step?.machine;
      if (
        !perCopy &&
        matched !== false &&
        marker !== undefined &&
        copyOf(model, marker, undefined, trace[index].instance) === undefined
      ) {
        ambiguous ??= marker;
      }
      if (matched === true) {
        setMark(key, { state, index, ...(open === undefined ? {} : { open }) });
      } else if (matched === undefined) {
        setMark(key, UNKNOWN_MARK);
      }
    };

    trace.forEach((event, index) => {
      const key = keyOf(event);
      const marking = since === undefined ? false : settledMatch(since, event);
      // the state before an input can be compared with the state after that same input, and
      // the state after it cannot, so a mark taken after an input serves only later inputs
      if (rule.since?.state === "before") {
        remark(marking, event.before, index, key, openBefore(event));
      }
      // a pattern on the state after an input that had not settled is matched without it, and
      // what the rule compares or ensures has to be read in states that had settled
      const unreadAfter = at.after === undefined ? undefined : openAfter(event);
      const matches = eventMatches(
        model,
        unreadAfter === undefined ? at : { ...at, after: undefined },
        event
      );
      // a pattern on whether the input ran says nothing where its outcome is unread
      const outcome =
        at.ran === undefined && at.refusedOrUntaken !== true ? undefined : quietUnread(at, event);
      const mark = markOf(key);
      const known = mark === undefined || "state" in mark ? mark : undefined;
      const moving =
        unreadAfter ??
        openAfter(event) ??
        (rule.keeps === undefined
          ? undefined
          : rule.since === undefined
            ? openBefore(event)
            : known?.open);
      if (outcome !== undefined && matches !== false) {
        uncompared++;
        unsettled.push({ index, event, subject, why: outcome });
      } else if (matches === true && moving !== undefined) {
        uncompared++;
        unsettled.push({ index, event, subject, why: moving });
      } else if (matches === undefined) {
        uncompared++;
        unmatched++;
      } else if (matches && rule.since !== undefined && known === undefined) {
        // a rule with a mark compares nothing at an input that has none, its ensures included
        uncompared++;
      } else if (matches) {
        const from = known?.state ?? event.before;
        const compared =
          rule.keeps === undefined ? undefined : differing(model, rule.keeps, event, from);
        for (const path of compared !== undefined && "missing" in compared
          ? compared.missing
          : []) {
          unrecorded.add(path);
        }
        const markIndex = known?.index;
        const input = {
          index,
          event,
          subject,
          ...(markIndex === undefined ? {} : { since: markIndex }),
        };
        if (compared !== undefined && "unattributed" in compared) {
          const { unattributed: handler, changed, noInstance } = compared;
          unattributed.push({ ...input, handler, changed, ...(noInstance ? { noInstance } : {}) });
        }
        const untold = compared !== undefined && "untold" in compared ? compared.untold : undefined;
        if (untold !== undefined) {
          unattributed.push({ ...input, handler: NO_INSTANCE, changed: untold });
        }
        const changed =
          compared !== undefined && "changed" in compared && !("unattributed" in compared)
            ? compared.changed
            : undefined;
        const handler =
          compared !== undefined && "handler" in compared ? compared.handler : undefined;
        // a term the state after the input does not hold leaves ensures untested
        const ensured =
          rule.ensures === undefined
            ? undefined
            : evalRecorded(rule.ensures, event.facts, event.after.values);
        const broke = ensured === false;
        // an input counts as checked only when every part the rule states was checked at it
        if (
          (rule.keeps !== undefined && (changed === undefined || untold !== undefined)) ||
          (rule.ensures !== undefined && ensured === undefined)
        ) {
          uncompared++;
        } else {
          checked++;
        }
        if (broke || (changed !== undefined && changed.length > 0)) {
          hits.push({
            index,
            event,
            subject,
            changed: changed ?? [],
            broke,
            since: markIndex,
            ...(handler === undefined ? {} : { handler }),
          });
        }
      }
      if (rule.since?.state === "after") {
        remark(marking, event.after, index, key, openAfter(event));
      }
      const clears = until === undefined ? false : settledMatch(until, event);
      // an end pattern that speaks about no step ends the mark of every copy
      const every = perCopy && until?.step === undefined;
      if (clears === true && every) {
        marks.clear();
        poisoned = false;
      } else if (clears === true) {
        setMark(key, undefined);
      } else if (clears === undefined && (every || markOf(key) !== undefined)) {
        setMark(every ? undefined : key, UNKNOWN_MARK);
      }
    });
  }
  hits.sort((a, b) => a.index - b.index);
  unattributed.sort((a, b) => a.index - b.index);
  unsettled.sort((a, b) => a.index - b.index);
  return {
    checked,
    uncompared,
    unmatched,
    unrecorded: [...unrecorded],
    hits,
    unattributed,
    unsettled,
    ...(ambiguous === undefined ? {} : { ambiguous }),
  };
}

function stepText(step: StepPattern): string {
  const kind = step.restores === undefined ? "" : step.restores ? "restoring " : "plain ";
  const on = step.on === undefined ? "" : `${step.on} `;
  const of = step.machine === undefined ? "" : ` of ${step.machine}`;
  const from = step.from === undefined ? "" : ` from ${step.from}`;
  const to = step.to === undefined ? "" : ` to ${step.to}`;
  return `a ${kind}${on}step${of}${from}${to}`;
}

/** Renders an event pattern the way the canonical text form spells it. */
export function eventPatternText(pattern: EventPattern): string {
  const what = pattern.step === undefined ? "an input" : stepText(pattern.step);
  // a command is named on an input it refused as well, so the three cases read differently
  const command = pattern.command;
  const runs =
    pattern.refusedOrUntaken === true
      ? command === undefined
        ? " that a command refuses or nothing takes"
        : ` that ${command} refuses or nothing takes`
      : command !== undefined
        ? pattern.ran === undefined
          ? ` that reaches ${command}`
          : pattern.ran
            ? ` that runs ${command}`
            : ` that ${command} refuses`
        : pattern.ran === undefined
          ? ""
          : pattern.ran
            ? " that runs something"
            : " that runs nothing";
  const writes =
    pattern.writes === undefined
      ? ""
      : ` that declares it writes ${pattern.writes.map((term) => term.path).join(" or ")}`;
  const from = pattern.before === undefined ? "" : ` from [${predText(pattern.before)}]`;
  const to = pattern.after === undefined ? "" : ` to [${predText(pattern.after)}]`;
  return `${what}${runs}${writes}${from}${to}`;
}

function keepsText(keeps: TermSelector): string {
  if ("terms" in keeps) {
    return keeps.terms.map((term) => term.path).join(", ");
  }
  const but = [
    keeps.exceptDerived === true ? "derived state" : undefined,
    keeps.exceptWrites === true ? "what the input declares it writes" : undefined,
    ...(keeps.except ?? []).map((term) => term.path),
  ].filter((part) => part !== undefined);
  return `all state${but.length > 0 ? ` but ${but.join(" and ")}` : ""}`;
}

/** Renders a trace rule the way the canonical text form spells it. */
export function traceRuleText(rule: TraceRule): string {
  const each = rule.each === undefined ? "" : `for each ${rule.each}, `;
  const subject = rule.each === undefined ? undefined : `that ${rule.each}`;
  const text = (pattern: EventPattern) => eventPatternText(bound(pattern, rule, subject));
  const parts: string[] = [];
  const mark = rule.since;
  if (rule.keeps !== undefined && mark === undefined) {
    parts.push(`keep ${keepsText(rule.keeps)} across ${text(rule.at)}`);
  } else if (rule.keeps !== undefined && mark !== undefined) {
    const last = text(mark.event).replace(/^an? /, "");
    const until = mark.until === undefined ? "" : `, until ${text(mark.until)}`;
    parts.push(
      `keep ${keepsText(rule.keeps)} at ${text(rule.at)} as it was ${mark.state} the last ${last}${until}`
    );
  }
  if (rule.ensures !== undefined) {
    parts.push(`ensure [${predText(rule.ensures)}] after ${text(rule.at)}`);
  }
  return `${each}${parts.join(", and ")}`;
}

/** An unverified finding at one input, named as the input. */
function undecided(
  rule: TraceRule,
  entry: { readonly index: number; readonly event: TraceEvent },
  message: string
): Finding {
  return {
    rule   : rule.id,
    status : "unverified",
    tier   : "trace",
    subject: `input ${entry.index} (${entry.event.input})`,
    message,
  };
}

/**
 * Says who a finding at an input speaks of: at a refused input the refusal, beside which the
 * change is stated, and otherwise the rule's subject and the handler that ran with it.
 */
function whoText(event: TraceEvent, subject: string | undefined, handler?: string): string {
  return refusedInput(event)
    ? `${refusedText(event)}, and `
    : subject === undefined
      ? ""
      : handler === undefined
        ? `${subject}: `
        : `${subject} or the handler ${handler}: `;
}

/** Says what a change was compared with: the state before the input, or the rule's mark. */
function againstText(rule: TraceRule, trace: readonly TraceEvent[], since: number | undefined) {
  return since === undefined
    ? "changed"
    : `changed since ${rule.since?.state ?? "before"} input ${since} (${trace[since].input})`;
}

/** Says what changed at an unattributed input, and why the rule cannot tell whether it leaves the change out. */
function unattributedText(
  model: Model,
  rule: TraceRule,
  trace: readonly TraceEvent[],
  entry: Unattributed
): string {
  const { event, handler } = entry;
  const instance = unknownInstance(event) ?? "the input names no instance";
  const unknown =
    handler === NO_INSTANCE
      ? undefined
      : handler === UNKNOWN_TAKER
        ? unknownTakerText(model, event)
        : handler === UNNAMED_ROW
          ? `the trace does not name the row of ${event.takenBy.slice("machine ".length)} that ran`
          : `the handler ${handler} of ${rowHandler(model, event)?.machine ?? event.takenBy} declares no writes`;
  const why = [
    handler === NO_INSTANCE || entry.noInstance === true ? instance : undefined,
    unknown,
  ].filter((part) => part !== undefined);
  const changed = `${entry.changed.join(", ")} ${againstText(rule, trace, entry.since)}`;
  return `${whoText(event, entry.subject)}${changed}, and ${why.join(", and ")}, so whether the rule leaves the change out is not known`;
}

/** Reports one trace rule. It decides nothing without a trace, and nothing from a trace no input of which matches. */
export function checkTraceRule(
  model: Model,
  rule: TraceRule,
  trace: readonly TraceEvent[] | undefined
): Finding[] {
  if (trace === undefined) {
    return [
      {
        rule   : rule.id,
        status : "unverified",
        tier   : "static",
        subject: "trace",
        message: "a rule over recorded inputs is tested only when a trace is supplied",
      },
    ];
  }
  const result = evalTraceRule(model, rule, trace);
  if (result.ambiguous !== undefined) {
    return [
      {
        rule   : rule.id,
        status : "unverified",
        tier   : "trace",
        subject: "trace",
        message: `a step of ${result.ambiguous} took the mark, and ${result.ambiguous} has more than one copy while the rule checks another machine, so which copy's mark applies is not known`,
      },
    ];
  }
  const idle = [
    result.unrecorded.length > 0
      ? `; the trace records no value for ${result.unrecorded.join(", ")}`
      : result.uncompared > result.unmatched
        ? `; ${result.uncompared - result.unmatched} matching input(s) had nothing to be compared with`
        : "",
    result.unmatched > 0
      ? `; ${result.unmatched} input(s) were not compared, because the pattern they had to match reads a term the trace did not record`
      : "",
  ].join("");
  // an input compared in a state that had not settled, or whose change no declared write can be
  // told to cover, is unverified, and is named
  const waits = [
    ...result.unsettled.map((entry) => ({
      index  : entry.index,
      finding: undecided(
        rule,
        entry,
        `${entry.subject === undefined ? "" : `${entry.subject}: `}not compared, because ${entry.why}`
      ),
    })),
    ...result.unattributed.map((entry) => ({
      index  : entry.index,
      finding: undecided(rule, entry, unattributedText(model, rule, trace, entry)),
    })),
  ]
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.finding);
  if (result.hits.length > 0) {
    const violated = result.hits.map((hit): Finding => {
      // a refused input's change is stated beside the refusal, not charged to the command
      const who = whoText(hit.event, hit.subject, hit.handler);
      const against = againstText(rule, trace, hit.since);
      return {
        rule   : rule.id,
        status : "violated",
        tier   : "trace",
        subject: `input ${hit.index} (${hit.event.input})`,
        message: `${who}${[
          hit.changed.length > 0 ? `${hit.changed.join(", ")} ${against}` : undefined,
          hit.broke && rule.ensures !== undefined
            ? `${predText(rule.ensures)} does not hold after it`
            : undefined,
        ]
          .filter((part) => part !== undefined)
          .join("; ")}`,
      };
    });
    return [...violated, ...waits];
  }
  if (waits.length > 0) {
    return waits;
  }
  return [
    result.checked > 0
      ? {
          rule   : rule.id,
          status : "observed",
          tier   : "trace",
          subject: "trace",
          message: `held at each of ${result.checked} matching input(s)${idle}`,
        }
      : {
          rule   : rule.id,
          status : "unverified",
          tier   : "trace",
          subject: "trace",
          message: `no recorded input was compared, so the trace does not test it${idle}`,
        },
  ];
}
