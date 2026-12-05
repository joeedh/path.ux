import { type Finding } from "./check";
import {
  type EventPattern,
  type Model,
  type Rule,
  type StepPattern,
  type TermSelector,
} from "./model";
import { evalPred, predText, type Term } from "./predicate";
import { type TraceEvent, type TraceState } from "./trace";
import { canonical } from "./trace_values";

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
}

export interface TraceRuleResult {
  /** Counts the inputs that matched and were compared. */
  readonly checked: number;
  /** Counts the inputs that matched while there was nothing to compare them with. */
  readonly uncompared: number;
  readonly hits: readonly TraceHit[];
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

function eventMatches(model: Model, pattern: EventPattern, event: TraceEvent): boolean {
  if (pattern.step !== undefined && !stepMatches(model, pattern.step, event)) {
    return false;
  }
  if (pattern.command !== undefined && pattern.command !== event.command) {
    return false;
  }
  if (pattern.ran !== undefined && pattern.ran !== event.ran) {
    return false;
  }
  // a fact belongs to the input, so a predicate on either side may read it
  const env = (side: TraceState) => (term: Term) =>
    event.facts?.has(term) ? event.facts.get(term) : side.values.get(term);
  if (pattern.before !== undefined && !evalPred(pattern.before, env(event.before))) {
    return false;
  }
  return pattern.after === undefined || evalPred(pattern.after, env(event.after));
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
  if (rule.each === "machine") {
    return [...model.machines.keys()];
  }
  if (rule.each === "command") {
    return [...model.commands.values()]
      .filter((command) => !usesWrites(rule.keeps) || command.writes !== undefined)
      .map((command) => command.id);
  }
  return [undefined];
}

/**
 * The paths among the kept state whose values differ between two states. Undefined means the
 * rule cannot judge this input, because it leaves out a command's writes and the command does
 * not declare them.
 */
function differing(
  model: Model,
  keeps: TermSelector,
  event: TraceEvent,
  from: TraceState
): string[] | undefined {
  const differs = (term: Term) =>
    canonical(term, event.after.values.get(term)) !== canonical(term, from.values.get(term));
  if ("terms" in keeps) {
    return keeps.terms.filter(differs).map((term) => term.path);
  }
  const skip = new Set<string>();
  if (keeps.exceptWrites === true && event.command !== undefined) {
    const writes = model.commands.get(event.command)?.writes;
    if (writes === undefined) {
      return undefined;
    }
    for (const term of writes) {
      skip.add(term.path);
    }
  }
  if (keeps.exceptDerived === true) {
    for (const definition of model.definitions) {
      skip.add(definition.term.path);
    }
  }
  return [...event.after.values.keys()]
    .filter((term) => !skip.has(term.path) && differs(term))
    .map((term) => term.path);
}

/** Runs one trace rule over a recorded trace and lists the inputs that break it. */
export function evalTraceRule(
  model: Model,
  rule: TraceRule,
  trace: readonly TraceEvent[]
): TraceRuleResult {
  let checked = 0;
  let uncompared = 0;
  const hits: TraceHit[] = [];

  for (const subject of subjectsOf(model, rule)) {
    const at = bound(rule.at, rule, subject);
    const since = rule.since === undefined ? undefined : bound(rule.since.event, rule, subject);
    const until =
      rule.since?.until === undefined ? undefined : bound(rule.since.until, rule, subject);
    let mark: { readonly state: TraceState; readonly index: number } | undefined;

    trace.forEach((event, index) => {
      if (rule.since !== undefined && since !== undefined && eventMatches(model, since, event)) {
        mark = { state: rule.since.state === "before" ? event.before : event.after, index };
      }
      if (eventMatches(model, at, event)) {
        const from = rule.since === undefined ? event.before : mark?.state;
        const changed =
          rule.keeps === undefined || from === undefined
            ? undefined
            : differing(model, rule.keeps, event, from);
        const env = (term: Term) =>
          event.facts?.has(term) ? event.facts.get(term) : event.after.values.get(term);
        const broke = rule.ensures !== undefined && !evalPred(rule.ensures, env);
        if (changed === undefined && rule.ensures === undefined) {
          uncompared++;
        } else {
          checked++;
          if (broke || (changed !== undefined && changed.length > 0)) {
            hits.push({ index, event, subject, changed: changed ?? [], broke, since: mark?.index });
          }
        }
      }
      if (until !== undefined && eventMatches(model, until, event)) {
        mark = undefined;
      }
    });
  }
  hits.sort((a, b) => a.index - b.index);
  return { checked, uncompared, hits };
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
  const input = pattern.ran === false ? "an input that runs nothing" : "an input";
  const what =
    pattern.step !== undefined
      ? stepText(pattern.step)
      : pattern.command !== undefined
        ? pattern.ran === false
          ? `an input that ${pattern.command} refuses`
          : `an input that runs ${pattern.command}`
        : input;
  const runs =
    pattern.step !== undefined && pattern.command !== undefined
      ? ` that runs ${pattern.command}`
      : "";
  const from = pattern.before === undefined ? "" : ` from [${predText(pattern.before)}]`;
  const to = pattern.after === undefined ? "" : ` to [${predText(pattern.after)}]`;
  return `${what}${runs}${from}${to}`;
}

function keepsText(keeps: TermSelector): string {
  if ("terms" in keeps) {
    return keeps.terms.map((term) => term.path).join(", ");
  }
  const but = [
    keeps.exceptDerived === true ? "derived state" : undefined,
    keeps.exceptWrites === true ? "what the input's command declares it writes" : undefined,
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
  const idle =
    result.uncompared > 0
      ? `; ${result.uncompared} matching input(s) had nothing to be compared with`
      : "";
  if (result.hits.length > 0) {
    return result.hits.map((hit) => {
      const who = hit.subject === undefined ? "" : `${hit.subject}: `;
      const against =
        hit.since === undefined
          ? "changed"
          : `changed since ${rule.since?.state ?? "before"} input ${hit.since} (${trace[hit.since].input})`;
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
