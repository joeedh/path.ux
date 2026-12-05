import {
  DESKTOP,
  hasEvent,
  knownEvent,
  rowProblem,
  startCommand,
  statesOf,
  transitionText,
  unknownEventText,
  type MachineDef,
  type Profile,
  type TransitionDef,
  type Verdict,
} from "./machine";
import {
  factsText,
  MachinePaths,
  NO_EFFECTS,
  type CommandStarts,
  type Effects,
  type PathOptions,
} from "./machine_paths";
import { always, and, or, type Pred } from "./predicate";
import { implies, satisfiable } from "./solve";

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
    | "unreachable-command"
    | "malformed-row"
    | "shadowed-row";
  readonly subject: string;
  readonly message: string;
  /** True when the analysis could not decide whether the fault is there. */
  readonly undecided?: true;
  /** True when the verdict may rest on facts carried from an earlier event of a gesture. */
  readonly carried?: true;
}

const ANY_INPUT: Profile = { name: "any", lacks: [], assume: [] };

/** What the rest of the app does to a machine: the machines before it, and the routes of commands. */
export interface Surroundings {
  /** Says when an earlier machine on the surface takes an event in the machine's start state. */
  readonly takenFirst?: (event: string) => Pred;
  /** Names the earlier machines on the surface that have a start row on an event. */
  readonly takers?: (event: string) => readonly string[];
  /** Says when the command of a `command:<id>` row runs. */
  readonly starts?: CommandStarts;
}

function listText(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function pathsOf(
  def: MachineDef,
  profile: Profile,
  invariants: readonly Pred[],
  effects: Effects,
  around: Surroundings,
  extra: Partial<PathOptions> = {}
): MachinePaths {
  const { takenFirst, starts } = around;
  return new MachinePaths(def, {
    profile,
    assume: invariants,
    takenFirst,
    starts,
    effects,
    ...extra,
  });
}

/**
 * Lists the rows that can fire on a platform, given what always holds of the app's state and
 * when an earlier machine on the surface takes the event. `sure` holds the rows that can fire,
 * and `maybe` the rows for which that could not be decided. `carried` holds the rows whose
 * verdict may rest on facts carried from an earlier event.
 */
export function firingRows(
  def: MachineDef,
  profile: Profile,
  invariants: readonly Pred[],
  effects: Effects = NO_EFFECTS,
  around: Surroundings = {}
): { sure: TransitionDef[]; maybe: TransitionDef[]; carried: TransitionDef[] } {
  const paths = pathsOf(def, profile, invariants, effects, around);
  return {
    sure   : def.transitions.filter((_, i) => paths.fires(i) === "yes"),
    maybe  : def.transitions.filter((_, i) => paths.fires(i) === "unknown"),
    carried: def.transitions.filter((_, i) => paths.carriedInto(i)),
  };
}

/**
 * Tells whether some row that runs a command can fire on a platform. `carried` says the verdict
 * may rest on facts carried from an earlier event: every row that fires leaves a state other than
 * the start, or for `no`, some row that does not fire does.
 */
export function commandReachable(
  def: MachineDef,
  command: string,
  profile: Profile,
  invariants: readonly Pred[],
  effects: Effects = NO_EFFECTS,
  around: Surroundings = {}
): { verdict: Verdict; carried: boolean } {
  const paths = pathsOf(def, profile, invariants, effects, around);
  const rows = def.transitions.flatMap((t, i) => (t.command === command ? [i] : []));
  const verdicts = rows.map((i) => paths.fires(i));
  const verdict = verdicts.includes("yes")
    ? "yes"
    : verdicts.includes("unknown")
      ? "unknown"
      : "no";
  const decided = rows.filter((_, n) => verdicts[n] === verdict);
  const carried =
    verdict === "yes"
      ? decided.every((i) => paths.carriedInto(i))
      : verdict === "no" && decided.some((i) => paths.carriedInto(i));
  return { verdict, carried };
}

/**
 * Tells whether a machine carries facts from one event to a later one, judged as `machineIssues`
 * judges it: under any input and under the profile.
 */
export function carriesFacts(
  def: MachineDef,
  profile: Profile,
  invariants: readonly Pred[],
  effects: Effects = NO_EFFECTS,
  around: Surroundings = {}
): boolean {
  return [ANY_INPUT, profile].some((judged) =>
    pathsOf(def, judged, invariants, effects, around).carriesFacts()
  );
}

/** Says why a row that never fires is a fault: an earlier row takes it, or its guard cannot hold. */
function neverMessage(paths: MachinePaths, index: number, assume: readonly Pred[]) {
  const t = paths.def.transitions[index];
  const facts = paths.factsAt(t.from);
  const guard = t.when ?? always;
  const earlier = paths.def.transitions
    .slice(0, index)
    .filter((other) => other.from === t.from && other.on === t.on)
    .map((other) => other.when ?? always);
  const here = and(...facts, guard);
  if (
    earlier.length > 0 &&
    satisfiable(here, assume).status !== "no" &&
    implies(here, or(...earlier), assume).status === "holds"
  ) {
    return {
      kind   : "dead-row",
      message: "an earlier row for the same state and event always fires first",
    } as const;
  }
  const alone = satisfiable(guard, assume).status === "no" || facts.length === 0;
  return {
    kind   : "unfireable-row",
    message: alone
      ? "the guard can never hold"
      : `the guard can never hold in ${t.from}, where ${factsText(facts)} always holds`,
  } as const;
}

/**
 * Checks the structure of one machine under a profile. A fault in the table itself is reported
 * whatever the platform: a row an earlier row always takes, a guard that can never hold where the
 * row is, a state nothing leads to. A row that only this platform cannot fire is `inert-row`,
 * which is not a fault. What the platform loses through such rows is a fault: a handler no row
 * can run any longer, a state with no way back, a held state with no restoring exit. A fault the
 * path analysis could not decide is marked `undecided`.
 *
 * The table is judged as the app delivers events, so a start row that an earlier machine on the
 * surface always takes first is `shadowed-row`. A state that only such a row, a row with a
 * problem as written, or a row on an event no host sends leads to is reported through that row
 * and not again.
 */
export function machineIssues(
  def: MachineDef,
  profile: Profile = DESKTOP,
  invariants: readonly Pred[] = [],
  effects: Effects = NO_EFFECTS,
  around: Surroundings = {}
): MachineIssue[] {
  const issues: MachineIssue[] = [];
  const rows = def.transitions;
  const table = pathsOf(def, ANY_INPUT, invariants, effects, around);
  const on = pathsOf(def, profile, invariants, effects, around);
  // the machine read alone, every row taken as well formed, says what a reported row hid
  const alone = pathsOf(def, ANY_INPUT, invariants, effects, around, {
    takenFirst: undefined,
    lenient   : true,
  });
  const push = (
    kind: MachineIssue["kind"],
    subject: string,
    message: string,
    sure: boolean,
    carried = false
  ) =>
    issues.push(
      !sure
        ? { kind, subject, message, undecided: true }
        : carried
          ? { kind, subject, message, carried: true }
          : { kind, subject, message }
    );
  // a start row that fires read alone and never as the surface delivers events is shadowed
  const shadowed = (i: number, verdict: Verdict): MachineIssue | undefined => {
    const t = rows[i];
    const read = alone.fires(i);
    if (t.from !== def.initial || verdict === "yes" || read === "no") {
      return undefined;
    }
    if (verdict === "unknown" && read === "unknown") {
      return undefined;
    }
    const names = around.takers?.(t.on) ?? [];
    const who = names.length === 0 ? "an earlier machine on the surface" : listText(names);
    const subject = transitionText(t);
    const takes = names.length > 1 ? "take" : "takes";
    if (verdict === "no") {
      return {
        kind: "shadowed-row",
        subject,
        message:
          read === "yes"
            ? `the row never fires, because ${who} always ${takes} the ${t.on} first`
            : `the row never fires with ${who} before it on the surface, and whether it fires read alone could not be decided: ${alone.firesReason(i)}`,
      };
    }
    return {
      kind: "shadowed-row",
      subject,
      message: `could not decide whether ${who} always ${takes} the ${t.on} first: ${table.firesReason(i)}`,
      undecided: true,
    };
  };
  // a fault found in a state other than the start may rest on facts carried to it
  const carriedRow = (i: number) => table.carriedInto(i) || on.carriedInto(i);
  const carriedState = (state: string) =>
    state !== def.initial && (table.carriesFacts() || on.carriesFacts());

  for (const t of rows) {
    if (!knownEvent(t.on)) {
      issues.push({
        kind   : "unknown-event",
        subject: transitionText(t),
        message: unknownEventText(t.on, ", so the row never fires"),
      });
    }
  }

  rows.forEach((t, i) => {
    const subject = transitionText(t);
    const problem = rowProblem(def, i);
    // a row on an event no host sends is reported above, as the reason it never fires
    if (!knownEvent(t.on)) {
      return;
    }
    if (problem !== undefined) {
      push("malformed-row", subject, problem, true);
      return;
    }
    // a row out of a state nothing reaches is reported with its state, or with the row that hid it
    if (!table.reached(t.from)) {
      return;
    }
    const verdict = table.fires(i);
    const shadow = shadowed(i, verdict);
    if (shadow !== undefined) {
      issues.push(shadow);
      if (shadow.undecided === undefined) {
        return;
      }
    }
    if (verdict === "no" && startCommand(t.on) !== undefined) {
      push("unfireable-row", subject, table.firesReason(i) ?? "the row never fires", true);
      return;
    }
    if (verdict === "no") {
      const { kind, message } = neverMessage(table, i, invariants);
      push(kind, subject, message, true, carriedRow(i));
      return;
    }
    if (verdict === "unknown" && shadow === undefined) {
      const reason = table.firesReason(i);
      push(
        "unfireable-row",
        subject,
        `could not decide whether the row can fire: ${reason}`,
        false
      );
    }
    // a row out of a state only this platform cannot reach is left to that state
    const inert = on.fires(i) === "no" && (!hasEvent(profile, t.on) || on.reached(t.from));
    if (!inert) {
      return;
    }
    const assume = [...profile.assume, ...invariants];
    issues.push({
      kind: "inert-row",
      subject,
      message: !hasEvent(profile, t.on)
        ? `${profile.name} input has no ${t.on} event`
        : startCommand(t.on) !== undefined
          ? (on.firesReason(i) ??
            `${startCommand(t.on)} never starts the machine with ${profile.name} input`)
          : satisfiable(and(...on.factsAt(t.from), t.when ?? always), assume).status === "no"
            ? `the guard can never hold with ${profile.name} input`
            : `with ${profile.name} input an earlier row always fires first`,
    });
  });

  const back = on.mayReturn();
  const surelyBack = on.surelyReturns();
  for (const state of statesOf(def)) {
    const reach = table.stateReach(state);
    // a state that only a row reported above leads to is reported through that row
    if (reach === "no" && alone.stateReach(state) === "yes") {
      continue;
    }
    if (reach !== "yes") {
      push(
        "unreachable-state",
        state,
        reach === "no"
          ? `no sequence of events leads to the state ${state}`
          : `could not decide whether a sequence of events leads to the state ${state}: ${table.stateReason(state)}`,
        reach === "no",
        carriedState(state)
      );
      continue;
    }
    // a state only this platform cannot get to holds nothing on it
    const reachHere = on.stateReach(state);
    if (reachHere === "no") {
      continue;
    }
    const unsure =
      reachHere === "unknown"
        ? `, if the machine reaches ${state}, which could not be decided`
        : "";
    if (!back.has(state)) {
      push(
        "trap-state",
        state,
        `no sequence of ${profile.name} events leads from ${state} back to ${def.initial}${unsure}`,
        unsure === "",
        carriedState(state)
      );
    } else if (!surelyBack.has(state)) {
      push(
        "trap-state",
        state,
        `could not show that ${profile.name} events always lead from ${state} back to ${def.initial}: a row on the way has a condition on state`,
        false
      );
    }
    if (state === def.initial) {
      continue;
    }
    const restoring = rows.flatMap((t, i) => (t.from === state && t.restores ? [i] : []));
    if (!restoring.some((i) => on.mayFire(i))) {
      push(
        "no-cancel",
        state,
        `the machine holds the input in ${state} with no ${profile.name} event that restores what it changed${unsure}`,
        unsure === "",
        carriedState(state)
      );
    } else if (!restoring.some((i) => on.available(i))) {
      push(
        "no-cancel",
        state,
        `could not show that a ${profile.name} event always restores what the machine changed in ${state}: each restoring row has a condition on state`,
        false
      );
    }
  }

  const verdictsOf = (paths: MachinePaths, picked: (t: TransitionDef) => boolean) =>
    rows.flatMap((t, i) => (picked(t) ? [paths.fires(i)] : []));
  const carriedAny = (picked: (t: TransitionDef) => boolean) =>
    rows.some((t, i) => picked(t) && carriedRow(i));
  const handlers = new Set(rows.flatMap((t) => (t.does === undefined ? [] : [t.does])));
  for (const name of handlers) {
    const anywhere = verdictsOf(table, (t) => t.does === name);
    const here = verdictsOf(on, (t) => t.does === name);
    if (anywhere.some((v) => v !== "no") && here.every((v) => v === "no")) {
      push(
        "lost-behaviour",
        name,
        `no row that does ${name} can fire with ${profile.name} input`,
        true,
        carriedAny((t) => t.does === name)
      );
    } else if (anywhere.includes("yes") && !here.includes("yes")) {
      push(
        "lost-behaviour",
        name,
        `could not decide whether a row that does ${name} can fire with ${profile.name} input`,
        false
      );
    }
  }

  const commands = new Set(rows.flatMap((t) => (t.command === undefined ? [] : [t.command])));
  for (const command of commands) {
    const verdicts: Verdict[] = verdictsOf(table, (t) => t.command === command);
    const hidden = verdictsOf(alone, (t) => t.command === command).includes("yes");
    if (verdicts.every((v) => v === "no") && hidden) {
      continue;
    }
    if (verdicts.every((v) => v === "no")) {
      push(
        "unreachable-command",
        command,
        `no row that runs ${command} can fire`,
        true,
        carriedAny((t) => t.command === command)
      );
    } else if (!verdicts.includes("yes")) {
      push(
        "unreachable-command",
        command,
        `could not decide whether a row that runs ${command} can fire`,
        false
      );
    }
  }
  return issues;
}
