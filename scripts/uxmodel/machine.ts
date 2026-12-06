import {
  always,
  evalPred,
  never,
  or,
  predText,
  termsOf,
  type Env,
  type Pred,
  type Term,
} from "./predicate";
import { normalizeChord } from "./keys";
import { implies, witnessText } from "./solve";

/** A row takes a machine from one state to another on an event, while its guard holds. */
export interface TransitionDef {
  readonly from: string;
  /**
   * The event name, such as `press`, `move`, `release`, `hold` or `key:Escape`. A row out of the
   * start state may instead be on `command:<id>`, which fires when that command runs by any route.
   */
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
  /** The machine takes part in dispatch only while this holds, which is read in its initial state. */
  readonly when?: Pred;
  /** The terms each named handler writes. A handler left out may write anything. */
  readonly writes?: Readonly<Record<string, readonly Term[]>>;
}

export function machine(
  id: string,
  initial: string,
  transitions: readonly TransitionDef[],
  when?: Pred,
  writes?: Readonly<Record<string, readonly Term[]>>
): MachineDef {
  return writes === undefined
    ? { id, initial, transitions, when }
    : { id, initial, transitions, when, writes };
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

/**
 * Tells whether an event can occur under a profile. A name no host sends never occurs, unless
 * `lenient` asks for a row with such a name to be read as though the name were known.
 */
export function hasEvent(profile: Profile, event: string, lenient = false): boolean {
  // a command is not an input, so whether it occurs is whether a route runs it
  if (startCommand(event) !== undefined) {
    return true;
  }
  if (!lenient && !knownEvent(event)) {
    return false;
  }
  return !profile.lacks.some((lack) =>
    lack.endsWith("*") ? event.startsWith(lack.slice(0, -1)) : event === lack
  );
}

/** Names the terms a command declares it writes, or undefined when it declares none. */
export type CommandWrites = (command: string) => readonly Term[] | undefined;

/** The answer to a question about whether something can happen. */
export type Verdict = "yes" | "no" | "unknown";

const POINTER_EVENTS = ["press", "release", "move", "hold", "cancel", "hover", "wheel"];

/**
 * Tells whether a name is one of the events a host sends to a machine. A host sends a key as
 * `normalizeChord` spells it, so a `key:` name in any other spelling is not one.
 */
export function knownEvent(name: string): boolean {
  return (
    POINTER_EVENTS.includes(name) ||
    (name.startsWith("key:") &&
      name.length > 4 &&
      normalizeChord(name.slice(4)) === name.slice(4)) ||
    startCommand(name) !== undefined
  );
}

/**
 * Says that a name is not an event a host sends, followed by `then`, and names the spelling a
 * host does send for a key in another spelling.
 */
export function unknownEventText(name: string, then = ""): string {
  const chord = name.startsWith("key:") ? normalizeChord(name.slice(4)) : "";
  const spelled = chord.length > 0 && knownEvent(`key:${chord}`) ? `key:${chord}` : undefined;
  return `${name} is not an event a host sends${then}${
    spelled === undefined ? "" : `; a host sends that key as ${spelled}`
  }`;
}

/** Returns the command a `command:<id>` event names, or undefined for any other event. */
export function startCommand(event: string): string | undefined {
  return event.startsWith("command:") && event.length > 8 ? event.slice(8) : undefined;
}

/**
 * Says what is wrong with a row as written, whatever the rest of the model holds, or undefined
 * when nothing is. A row with a problem never fires: the host does not deliver its event.
 */
export function rowProblem(def: MachineDef, index: number): string | undefined {
  const t = def.transitions[index];
  const command = startCommand(t.on);
  if (t.from === def.initial && t.on.startsWith("key:")) {
    return `a key row out of the start state never fires, because the host sends a key to a machine only while it is away from its start state; bind ${t.on.slice(4)} in a keymap to a command and start the machine on that command with a command:<id> row`;
  }
  if (command === undefined) {
    return undefined;
  }
  if (t.from !== def.initial) {
    return `a command:${command} row has to leave the start state ${def.initial}, since a command starts a machine and does not reach one that is away from its start`;
  }
  if (t.command !== undefined) {
    return `a command:${command} row cannot run a command of its own, since ${command} has already run when it fires`;
  }
  if (t.when !== undefined && termsOf(t.when).some((term) => term.fact)) {
    return `the guard of a command:${command} row reads a pointer fact, and a command carries no pointer event`;
  }
  if (def.when !== undefined && termsOf(def.when).some((term) => term.fact)) {
    return `the machine's condition reads a pointer fact, and a command:${command} row is taken with no pointer event`;
  }
  return undefined;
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
  /** The surface the machine is on, which tells apart two copies of one machine. */
  readonly surface?: string;
}

/** Runs a declared machine: the declaration decides, and the host supplies the handlers. */
export class MachineRunner<E> {
  state: string;

  constructor(
    readonly def: MachineDef,
    private readonly handlers: Readonly<Record<string, (event: E) => void>>,
    readonly surface?: string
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
    const step: MachineStep = {
      machine: this.def.id,
      from   : this.state,
      on     : t.on,
      row    : index,
      to     : t.to,
      ...(this.surface === undefined ? {} : { surface: this.surface }),
    };
    this.state = t.to;
    if (t.does !== undefined) {
      this.handlers[t.does]?.(payload);
    }
    return step;
  }
}

/**
 * Checks one recorded step against a machine's declaration, given the state the step before it
 * ended in, which `whence` describes. `holds` answers a guard over the recorded facts and state,
 * or undefined when it reads a term that was not recorded. Returns the fault, with `startsAway`
 * where the step starts somewhere else, or `unread` with the guard that could not be answered, or
 * nothing when the step conforms.
 */
export function stepCheck(
  def: MachineDef,
  expected: string,
  step: MachineStep,
  holds: (pred: Pred) => boolean | undefined,
  whence = `the step before it ended in ${expected}`
): { readonly fault?: string; readonly startsAway?: true; readonly unread?: Pred } {
  if (step.from !== expected) {
    return { fault: `starts in ${step.from}, and ${whence}`, startsAway: true };
  }
  let first = -1;
  for (const [i, t] of def.transitions.entries()) {
    // the host never takes a row with a problem as written (or on an event no host sends)
    if (
      t.from !== step.from ||
      t.on !== step.on ||
      rowProblem(def, i) !== undefined ||
      !knownEvent(t.on)
    ) {
      continue;
    }
    const matched = holds(t.when ?? always);
    if (matched === undefined) {
      return { unread: t.when ?? always };
    }
    if (matched) {
      first = i;
      break;
    }
  }
  if (first < 0) {
    return { fault: `no row handles ${step.on} in ${step.from} with the recorded facts` };
  }
  if (step.row !== first) {
    return { fault: `fired row ${step.row} but the first matching row is ${first}` };
  }
  if (def.transitions[first].to !== step.to) {
    return { fault: `ended in ${step.to} but the row goes to ${def.transitions[first].to}` };
  }
  return {};
}

/** Checks one recorded step as `stepCheck` does, with every term read from `env`. */
export function stepFault(
  def: MachineDef,
  expected: string,
  step: MachineStep,
  env: Env
): string | undefined {
  return stepCheck(def, expected, step, (pred) => evalPred(pred, env)).fault;
}
