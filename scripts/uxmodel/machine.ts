import {
  always,
  and,
  evalPred,
  never,
  not,
  or,
  predText,
  termsOf,
  type Env,
  type Pred,
  type Term,
} from "./predicate";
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

export function hasEvent(profile: Profile, event: string): boolean {
  return !profile.lacks.some((lack) =>
    lack.endsWith("*") ? event.startsWith(lack.slice(0, -1)) : event === lack
  );
}

/** Names the terms a command declares it writes, or undefined when it declares none. */
export type CommandWrites = (command: string) => readonly Term[] | undefined;

const WRITES_UNKNOWN: CommandWrites = () => undefined;

/** Lists the terms a row's handler and command write, or undefined when either may write anything. */
export function rowWrites(
  def: MachineDef,
  t: TransitionDef,
  commandWrites: CommandWrites
): Term[] | undefined {
  const out: Term[] = [];
  for (const own of [
    t.does === undefined ? [] : def.writes?.[t.does],
    t.command === undefined ? [] : commandWrites(t.command),
  ]) {
    if (own === undefined) {
      return undefined;
    }
    out.push(...own);
  }
  return out;
}

/** Tells whether a list of written terms, undefined meaning anything, touches a term `pred` reads. */
export function writesInto(writes: readonly Term[] | undefined, pred: Pred): boolean {
  const read = termsOf(pred);
  return writes === undefined || writes.some((term) => read.includes(term));
}

/**
 * Finds the rows that cannot assume the machine's `when`. Dispatch reads `when` only while the
 * machine is in its initial state, so a row out of a later state may assume it only when no row
 * on a path from the initial state to that state writes a term `when` reads.
 */
export function whenBlocked(
  def: MachineDef,
  commandWrites: CommandWrites = WRITES_UNKNOWN
): Set<TransitionDef> {
  const blocked = new Set<TransitionDef>();
  if (def.when === undefined) {
    return blocked;
  }
  // a path that comes back to the initial state reads `when` again
  const away = def.transitions.filter((t) => t.to !== def.initial);
  const reach = reachedBy(def, away);
  const spoiled = new Set<string>();
  const queue: string[] = [];
  for (const t of away) {
    if (reach.has(t.from) && writesInto(rowWrites(def, t, commandWrites), def.when)) {
      queue.push(t.to);
    }
  }
  while (queue.length > 0) {
    const state = queue.pop()!;
    if (spoiled.has(state)) {
      continue;
    }
    spoiled.add(state);
    queue.push(...away.filter((t) => t.from === state).map((t) => t.to));
  }
  for (const t of def.transitions) {
    if (t.from !== def.initial && spoiled.has(t.from)) {
      blocked.add(t);
    }
  }
  return blocked;
}

/** Gives the assumptions one row is judged under. */
type AssumeFor = (t: TransitionDef) => readonly Pred[];

/**
 * Holds two readings of what each row may assume. `tight` assumes the machine's `when` at every
 * row, and `loose` assumes it only at the rows `whenBlocked` leaves alone. A claim that holds
 * under one reading and not the other is not decided.
 */
interface Readings {
  readonly tight: AssumeFor;
  readonly loose: AssumeFor;
  readonly blocked: ReadonlySet<TransitionDef>;
}

function readings(def: MachineDef, base: readonly Pred[], commandWrites: CommandWrites): Readings {
  const blocked = whenBlocked(def, commandWrites);
  const withWhen = [...base, def.when ?? always];
  return {
    tight: () => withWhen,
    loose: (t) => (blocked.has(t) ? base : withWhen),
    blocked,
  };
}

function canFire(t: TransitionDef, profile: Profile, assumeFor: AssumeFor): boolean {
  return hasEvent(profile, t.on) && satisfiable(t.when ?? always, assumeFor(t)).status !== "no";
}

/** The rows of a machine that an earlier row for the same state and event always takes. */
function deadRows(def: MachineDef, assumeFor: AssumeFor): Set<TransitionDef> {
  const dead = new Set<TransitionDef>();
  def.transitions.forEach((later, i) => {
    const earlier = def.transitions
      .slice(0, i)
      .filter((other) => other.from === later.from && other.on === later.on)
      .map((other) => other.when ?? always);
    const assume = assumeFor(later);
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
function liveRows(def: MachineDef, profile: Profile, assumeFor: AssumeFor): TransitionDef[] {
  const dead = deadRows(def, assumeFor);
  return def.transitions.filter((t) => !dead.has(t) && canFire(t, profile, assumeFor));
}

/** The states from which a machine can get back to its initial state, using the given rows. */
function canReturn(def: MachineDef, live: readonly TransitionDef[]): Set<string> {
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

/** The answer to a question about whether something can happen. */
export type Verdict = "yes" | "no" | "unknown";

/**
 * Tells whether a row can fire on a platform: its event occurs, and some state allowed by the
 * assumptions has the machine applying, its guard matching and no earlier row for the same
 * state and event matching. A row that leaves the initial state also needs `takenFirst` to be
 * false, which says when an earlier machine on the surface takes the event. At a row that
 * `whenBlocked` names, a "no" that only `when` gives is unknown.
 */
function rowFires(
  def: MachineDef,
  index: number,
  profile: Profile,
  assume: readonly Pred[],
  takenFirst: (event: string) => Pred,
  blocked: ReadonlySet<TransitionDef>
): Verdict {
  const t = def.transitions[index];
  if (!hasEvent(profile, t.on)) {
    return "no";
  }
  const earlier = def.transitions
    .slice(0, index)
    .filter((other) => other.from === t.from && other.on === t.on)
    .map((other) => other.when ?? always);
  const free = t.from === def.initial ? not(takenFirst(t.on)) : always;
  const core = and(t.when ?? always, not(or(...earlier)), free);
  const all = [...profile.assume, ...assume];
  const tight = satisfiable(and(def.when ?? always, core), all).status;
  if (tight !== "no" || !blocked.has(t)) {
    return tight;
  }
  return satisfiable(core, all).status === "no" ? "no" : "unknown";
}

function reachedBy(def: MachineDef, rows: readonly TransitionDef[]): Set<string> {
  const seen = new Set([def.initial]);
  const queue = [def.initial];
  while (queue.length > 0) {
    const state = queue.pop()!;
    for (const t of rows) {
      if (t.from === state && !seen.has(t.to)) {
        seen.add(t.to);
        queue.push(t.to);
      }
    }
  }
  return seen;
}

/**
 * Lists the rows that can fire on a platform, given what always holds of the app's state and
 * when an earlier machine on the surface takes the event. `sure` holds the rows that can fire,
 * and `maybe` the rows for which that could not be decided.
 */
export function firingRows(
  def: MachineDef,
  profile: Profile,
  invariants: readonly Pred[],
  takenFirst: (event: string) => Pred = () => never,
  commandWrites: CommandWrites = WRITES_UNKNOWN
): { sure: TransitionDef[]; maybe: TransitionDef[] } {
  const blocked = whenBlocked(def, commandWrites);
  const verdicts = def.transitions.map((_, i) =>
    rowFires(def, i, profile, invariants, takenFirst, blocked)
  );
  return {
    sure : def.transitions.filter((_, i) => verdicts[i] === "yes"),
    maybe: def.transitions.filter((_, i) => verdicts[i] === "unknown"),
  };
}

/**
 * Tells whether some row that runs a command can fire on a platform, from a state the machine
 * can reach. `yes` needs a row that can fire from a state reached through rows that can fire.
 */
export function commandReachable(
  def: MachineDef,
  command: string,
  profile: Profile,
  invariants: readonly Pred[],
  takenFirst: (event: string) => Pred = () => never,
  commandWrites: CommandWrites = WRITES_UNKNOWN
): Verdict {
  const blocked = whenBlocked(def, commandWrites);
  const verdicts = def.transitions.map((_, i) =>
    rowFires(def, i, profile, invariants, takenFirst, blocked)
  );
  const rows = (allowed: readonly Verdict[]) =>
    def.transitions.filter((_, i) => allowed.includes(verdicts[i]));
  const runs = (allowed: readonly Verdict[]) => {
    const reach = reachedBy(def, rows(allowed));
    return rows(allowed).some((t) => t.command === command && reach.has(t.from));
  };
  if (runs(["yes"])) {
    return "yes";
  }
  return runs(["yes", "unknown"]) ? "unknown" : "no";
}

const POINTER_EVENTS = ["press", "release", "move", "hold", "cancel", "hover", "wheel"];

/** Tells whether a name is one of the events a host sends to a machine. */
export function knownEvent(name: string): boolean {
  return POINTER_EVENTS.includes(name) || (name.startsWith("key:") && name.length > 4);
}

export interface MachineIssue {
  readonly kind:
    | "unknown-event"
    | "dead-row"
    | "unfireable-row"
    | "inert-row"
    | "lost-behaviour"
    | "unreachable-state"
    | "trap-state"
    | "no-cancel"
    | "unreachable-command";
  readonly subject: string;
  readonly message: string;
  /** True when the fault holds only if `when` still holds at rows `whenBlocked` names. */
  readonly undecided?: true;
}

const ANY_INPUT: Profile = { name: "any", lacks: [], assume: [] };

/** One reading of a machine's table: which rows fire, and which states they reach. */
function analyse(def: MachineDef, profile: Profile, base: AssumeFor, onProfile: AssumeFor) {
  const sound = liveRows(def, ANY_INPUT, base);
  const live = liveRows(def, profile, onProfile);
  return {
    dead: deadRows(def, base),
    sound,
    live,
    soundReach: reachedBy(def, sound),
    reach     : reachedBy(def, live),
    back      : canReturn(def, live),
  };
}

const UNDECIDED_NOTE =
  "; this holds only if the machine's condition still holds after it leaves its initial state, and a handler or command on the way may change what the condition reads";

/**
 * Checks the structure of one machine under a profile. A fault in the table itself is reported
 * whatever the platform: a row an earlier row always takes, a guard that can never hold, a state
 * nothing leads to. A row that only this platform cannot fire is `inert-row`, which is not a
 * fault. What the platform loses through such rows is a fault: a handler no row can run any
 * longer, a state with no way back, a held state with no restoring exit. A fault that holds only
 * where `when` may no longer hold is marked `undecided`.
 */
export function machineIssues(
  def: MachineDef,
  profile: Profile = DESKTOP,
  invariants: readonly Pred[] = [],
  commandWrites: CommandWrites = WRITES_UNKNOWN
): MachineIssue[] {
  const issues: MachineIssue[] = [];
  const rows = def.transitions;
  const plain = readings(def, invariants, commandWrites);
  const onProfile = readings(def, [...profile.assume, ...invariants], commandWrites);
  const tight = analyse(def, profile, plain.tight, onProfile.tight);
  const loose =
    plain.blocked.size === 0 ? tight : analyse(def, profile, plain.loose, onProfile.loose);
  // a fault is decided when the loose reading has it, and undecided when only the tight one does
  const report = (
    kind: MachineIssue["kind"],
    subject: string,
    message: string,
    inLoose: boolean,
    inTight: boolean
  ) => {
    if (inLoose) {
      issues.push({ kind, subject, message });
    } else if (inTight) {
      issues.push({ kind, subject, message: `${message}${UNDECIDED_NOTE}`, undecided: true });
    }
    return inLoose || inTight;
  };

  for (const t of rows) {
    if (!knownEvent(t.on)) {
      issues.push({
        kind   : "unknown-event",
        subject: transitionText(t),
        message: `${t.on} is not an event a host sends, so no profile can say whether it occurs`,
      });
    }
  }

  for (const t of rows) {
    const subject = transitionText(t);
    const deadMessage = "an earlier row for the same state and event always fires first";
    const unfireable = "the guard can never hold";
    if (
      report("dead-row", subject, deadMessage, loose.dead.has(t), false) ||
      report("unfireable-row", subject, unfireable, !loose.sound.includes(t), false) ||
      report("dead-row", subject, deadMessage, false, tight.dead.has(t)) ||
      report("unfireable-row", subject, unfireable, false, !tight.sound.includes(t))
    ) {
      continue;
    }
    if (!loose.live.includes(t)) {
      const assume = onProfile.loose(t);
      issues.push({
        kind: "inert-row",
        subject,
        message: !hasEvent(profile, t.on)
          ? `${profile.name} input has no ${t.on} event`
          : satisfiable(t.when ?? always, assume).status === "no"
            ? `the guard can never hold with ${profile.name} input`
            : `with ${profile.name} input an earlier row always fires first`,
      });
    }
  }

  for (const state of statesOf(def)) {
    const nothingLeads = `no sequence of events leads to the state ${state}`;
    if (
      report(
        "unreachable-state",
        state,
        nothingLeads,
        !loose.soundReach.has(state),
        !tight.soundReach.has(state)
      )
    ) {
      continue;
    }
    // a state only this platform cannot get to holds nothing on it
    if (!loose.reach.has(state)) {
      continue;
    }
    report(
      "trap-state",
      state,
      `no sequence of ${profile.name} events leads from ${state} back to ${def.initial}`,
      tight.reach.has(state) && !loose.back.has(state),
      !tight.back.has(state)
    );
    const cancels = (live: readonly TransitionDef[]) =>
      live.some((t) => t.from === state && t.restores === true);
    if (state !== def.initial) {
      report(
        "no-cancel",
        state,
        `the machine holds the input in ${state} with no ${profile.name} event that restores what it changed`,
        tight.reach.has(state) && !cancels(loose.live),
        !cancels(tight.live)
      );
    }
  }

  const handlers = new Set(rows.flatMap((t) => (t.does === undefined ? [] : [t.does])));
  const does = (reading: typeof tight, name: string, sound: boolean) =>
    (sound ? reading.sound : reading.live).some(
      (t) => t.does === name && (sound ? reading.soundReach : reading.reach).has(t.from)
    );
  for (const name of handlers) {
    report(
      "lost-behaviour",
      name,
      `no row that does ${name} can fire with ${profile.name} input`,
      does(tight, name, true) && !does(loose, name, false),
      does(loose, name, true) && !does(tight, name, false)
    );
  }

  const commands = new Set(rows.flatMap((t) => (t.command === undefined ? [] : [t.command])));
  const runs = (reading: typeof tight, command: string) =>
    reading.sound.some((t) => t.command === command && reading.soundReach.has(t.from));
  for (const command of commands) {
    report(
      "unreachable-command",
      command,
      `no row that runs ${command} can fire`,
      !runs(loose, command),
      !runs(tight, command)
    );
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
 * be in. `holds` answers a guard over the recorded facts and state, or undefined when it reads a
 * term that was not recorded. Returns the fault, or `unread` with the guard that could not be
 * answered, or nothing when the step conforms.
 */
export function stepCheck(
  def: MachineDef,
  expected: string,
  step: MachineStep,
  holds: (pred: Pred) => boolean | undefined
): { readonly fault?: string; readonly unread?: Pred } {
  if (step.from !== expected) {
    return { fault: `started in ${step.from} but the machine was in ${expected}` };
  }
  let first = -1;
  for (const [i, t] of def.transitions.entries()) {
    if (t.from !== step.from || t.on !== step.on) {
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
