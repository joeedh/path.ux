import { always, evalPred, never, or, predText, type Env, type Pred } from "./predicate";
import { implies, satisfiable, witnessText } from "./solve";

/** A row takes a machine from one state to another on an event, while its guard holds. */
export interface TransitionDef {
  readonly from: string;
  /** The event name, such as `press`, `move`, `release`, `hold` or `key:Escape`. */
  readonly on: string;
  readonly to: string;
  /** A guard over the event's facts and over state. Absent means always. */
  readonly when?: Pred;
  /** Names the handler the host runs when the row fires. */
  readonly does?: string;
  /** The command the row runs, which makes the gesture a route to that command. */
  readonly command?: string;
  /** True when the row undoes everything the machine changed since it left its initial state. */
  readonly restores?: boolean;
}

export type RowOptions = Pick<TransitionDef, "when" | "does" | "command" | "restores">;

/** Writes one row in reading order: from a state, on an event, to a state. */
export function row(from: string, on: string, to: string, options: RowOptions = {}): TransitionDef {
  return { from, on, to, ...options };
}

/**
 * A small state machine over the pointer. Rows are tried in order and the first whose event and
 * guard match fires, so an earlier row can hide a later one. While the machine is away from its
 * initial state it owns the pointer and the keyboard.
 */
export interface MachineDef {
  readonly id: string;
  readonly initial: string;
  readonly transitions: readonly TransitionDef[];
  /** The machine takes part in dispatch only while this holds. */
  readonly when?: Pred;
}

export function machine(
  id: string,
  initial: string,
  transitions: readonly TransitionDef[],
  when?: Pred
): MachineDef {
  return { id, initial, transitions, when };
}

export function statesOf(def: MachineDef): string[] {
  const states = new Set([def.initial]);
  for (const t of def.transitions) {
    states.add(t.from);
    states.add(t.to);
  }
  return [...states];
}

export function transitionText(t: TransitionDef): string {
  const guard = t.when === undefined ? "" : ` [${predText(t.when)}]`;
  const effects = [t.command === undefined ? undefined : `run ${t.command}`, t.does]
    .filter((part) => part !== undefined)
    .join(", ");
  const tail = `${effects ? `: ${effects}` : ""}${t.restores ? " (restores)" : ""}`;
  return `${t.from} --${t.on}--> ${t.to}${guard}${tail}`;
}

/**
 * What an input platform can do, held as data. A rule set is checked under one profile, so a
 * gesture that needs an event the platform lacks is reported as unreachable.
 */
export interface Profile {
  readonly name: string;
  /** Event names that cannot occur. A trailing `*` matches every event with that prefix. */
  readonly lacks: readonly string[];
  /** Predicates that hold of every event's facts on the platform. */
  readonly assume: readonly Pred[];
}

export const DESKTOP: Profile = { name: "desktop", lacks: [], assume: [] };

export function hasEvent(profile: Profile, event: string): boolean {
  return !profile.lacks.some((lack) =>
    lack.endsWith("*") ? event.startsWith(lack.slice(0, -1)) : event === lack
  );
}

function canFire(t: TransitionDef, profile: Profile, assume: readonly Pred[]): boolean {
  return hasEvent(profile, t.on) && satisfiable(t.when ?? always, assume).status !== "no";
}

/** The rows of a machine that an earlier row for the same state and event always takes. */
export function deadRows(def: MachineDef, assume: readonly Pred[]): Set<TransitionDef> {
  const dead = new Set<TransitionDef>();
  def.transitions.forEach((later, i) => {
    const earlier = def.transitions
      .slice(0, i)
      .filter((other) => other.from === later.from && other.on === later.on)
      .map((other) => other.when ?? always);
    // a row whose own guard can never hold is reported as unfireable, not as hidden
    if (
      earlier.length > 0 &&
      satisfiable(later.when ?? always, assume).status !== "no" &&
      implies(later.when ?? always, or(...earlier), assume).status === "holds"
    ) {
      dead.add(later);
    }
  });
  return dead;
}

/** The rows that can fire on a platform: not dead, and with an event and facts that can occur. */
function liveRows(def: MachineDef, profile: Profile, assume: readonly Pred[]): TransitionDef[] {
  const dead = deadRows(def, assume);
  return def.transitions.filter((t) => !dead.has(t) && canFire(t, profile, assume));
}

/** The states a machine can get to from its initial state, using only rows that can fire. */
export function reachable(def: MachineDef, profile: Profile, assume: readonly Pred[]): Set<string> {
  const live = liveRows(def, profile, assume);
  const seen = new Set([def.initial]);
  const queue = [def.initial];
  while (queue.length > 0) {
    const state = queue.pop()!;
    for (const t of live) {
      if (t.from === state && !seen.has(t.to)) {
        seen.add(t.to);
        queue.push(t.to);
      }
    }
  }
  return seen;
}

/** The states from which a machine can get back to its initial state. */
export function canReturn(def: MachineDef, profile: Profile, assume: readonly Pred[]): Set<string> {
  const live = liveRows(def, profile, assume);
  const ok = new Set([def.initial]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of live) {
      if (!ok.has(t.from) && ok.has(t.to)) {
        ok.add(t.from);
        grew = true;
      }
    }
  }
  return ok;
}

export interface MachineIssue {
  readonly kind:
    | "dead-row"
    | "unfireable-row"
    | "unreachable-state"
    | "trap-state"
    | "no-cancel"
    | "unreachable-command";
  readonly subject: string;
  readonly message: string;
}

/**
 * Checks the structure of one machine under a profile: rows an earlier row always takes, states
 * nothing leads to, states with no way back, held states with no restoring exit, and commands
 * whose every row has become unreachable.
 */
export function machineIssues(
  def: MachineDef,
  profile: Profile = DESKTOP,
  invariants: readonly Pred[] = []
): MachineIssue[] {
  const issues: MachineIssue[] = [];
  const rows = def.transitions;
  const assume = [...profile.assume, ...invariants, def.when ?? always];

  const dead = deadRows(def, assume);
  const live = liveRows(def, profile, assume);
  for (const t of dead) {
    issues.push({
      kind   : "dead-row",
      subject: transitionText(t),
      message: "an earlier row for the same state and event always fires first",
    });
  }

  for (const t of rows) {
    if (!dead.has(t) && !live.includes(t)) {
      issues.push({
        kind   : "unfireable-row",
        subject: transitionText(t),
        message: hasEvent(profile, t.on)
          ? `the guard can never hold with ${profile.name} input`
          : `${profile.name} input has no ${t.on} event`,
      });
    }
  }

  const reach = reachable(def, profile, assume);
  const back = canReturn(def, profile, assume);
  for (const state of statesOf(def)) {
    if (!reach.has(state)) {
      issues.push({
        kind   : "unreachable-state",
        subject: state,
        message: `no sequence of ${profile.name} events leads to the state ${state}`,
      });
      continue;
    }
    if (!back.has(state)) {
      issues.push({
        kind   : "trap-state",
        subject: state,
        message: `no sequence of ${profile.name} events leads from ${state} back to ${def.initial}`,
      });
    }
    const cancels = live.some((t) => t.from === state && t.restores === true);
    if (state !== def.initial && !cancels) {
      issues.push({
        kind   : "no-cancel",
        subject: state,
        message: `the machine holds the input in ${state} with no ${profile.name} event that restores what it changed`,
      });
    }
  }

  const commands = new Set(rows.flatMap((t) => (t.command === undefined ? [] : [t.command])));
  for (const command of commands) {
    if (!live.some((t) => t.command === command && reach.has(t.from))) {
      issues.push({
        kind   : "unreachable-command",
        subject: command,
        message: `no row that runs ${command} can fire with ${profile.name} events`,
      });
    }
  }
  return issues;
}

/**
 * Looks for an event the machine ignores in its initial state. Returns the facts of one such
 * event as text, or undefined when every event that satisfies `within` is handled.
 */
export function uncovered(
  def: MachineDef,
  event: string,
  within: Pred,
  assume: readonly Pred[] = []
): string | undefined {
  const guards = def.transitions
    .filter((t) => t.from === def.initial && t.on === event)
    .map((t) => t.when ?? always);
  const handled = guards.length === 0 ? never : or(...guards);
  const result = implies(within, handled, [...assume, def.when ?? always]);
  return result.status === "fails" ? witnessText(result.witness) : undefined;
}

/** One step a machine took, kept so that a trace can be checked against the declaration. */
export interface MachineStep {
  readonly machine: string;
  readonly from: string;
  readonly on: string;
  /** The index of the row that fired. */
  readonly row: number;
  readonly to: string;
}

/** Runs a declared machine: the declaration decides, and the host supplies the handlers. */
export class MachineRunner<E> {
  state: string;

  constructor(
    readonly def: MachineDef,
    private readonly handlers: Readonly<Record<string, (event: E) => void>>
  ) {
    this.state = def.initial;
  }

  get idle(): boolean {
    return this.state === this.def.initial;
  }

  /** Finds the row an event would fire, without firing it. */
  match(event: string, env: Env): number {
    return this.def.transitions.findIndex(
      (t) => t.from === this.state && t.on === event && evalPred(t.when ?? always, env)
    );
  }

  /** Fires a row found by `match`: moves, runs the row's handler, and reports the step. */
  fire(index: number, payload: E): MachineStep {
    const t = this.def.transitions[index];
    const step = { machine: this.def.id, from: this.state, on: t.on, row: index, to: t.to };
    this.state = t.to;
    if (t.does !== undefined) {
      this.handlers[t.does]?.(payload);
    }
    return step;
  }
}

/**
 * Checks one recorded step against a machine's declaration, given the state the machine should
 * be in and the facts recorded with the step. Returns the fault, or undefined when it conforms.
 */
export function stepFault(
  def: MachineDef,
  expected: string,
  step: MachineStep,
  env: Env
): string | undefined {
  if (step.from !== expected) {
    return `started in ${step.from} but the machine was in ${expected}`;
  }
  const first = def.transitions.findIndex(
    (t) => t.from === step.from && t.on === step.on && evalPred(t.when ?? always, env)
  );
  if (first < 0) {
    return `no row handles ${step.on} in ${step.from} with the recorded facts`;
  }
  if (step.row !== first) {
    return `fired row ${step.row} but the first matching row is ${first}`;
  }
  if (def.transitions[first].to !== step.to) {
    return `ended in ${step.to} but the row goes to ${def.transitions[first].to}`;
  }
  return undefined;
}
