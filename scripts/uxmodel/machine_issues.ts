import {
  DESKTOP,
  hasEvent,
  knownEvent,
  statesOf,
  transitionText,
  type MachineDef,
  type Profile,
  type TransitionDef,
  type Verdict,
} from "./machine";
import { factsText, MachinePaths, NO_EFFECTS, type Effects } from "./machine_paths";
import { always, and, never, or, type Pred } from "./predicate";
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
    | "unreachable-command";
  readonly subject: string;
  readonly message: string;
  /** True when the analysis could not decide whether the fault is there. */
  readonly undecided?: true;
}

const ANY_INPUT: Profile = { name: "any", lacks: [], assume: [] };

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
  effects: Effects = NO_EFFECTS
): { sure: TransitionDef[]; maybe: TransitionDef[] } {
  const paths = new MachinePaths(def, { profile, assume: invariants, takenFirst, effects });
  return {
    sure : def.transitions.filter((_, i) => paths.fires(i) === "yes"),
    maybe: def.transitions.filter((_, i) => paths.fires(i) === "unknown"),
  };
}

/** Tells whether some row that runs a command can fire on a platform. */
export function commandReachable(
  def: MachineDef,
  command: string,
  profile: Profile,
  invariants: readonly Pred[],
  takenFirst: (event: string) => Pred = () => never,
  effects: Effects = NO_EFFECTS
): Verdict {
  const paths = new MachinePaths(def, { profile, assume: invariants, takenFirst, effects });
  const verdicts = def.transitions.flatMap((t, i) =>
    t.command === command ? [paths.fires(i)] : []
  );
  return verdicts.includes("yes") ? "yes" : verdicts.includes("unknown") ? "unknown" : "no";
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
 */
export function machineIssues(
  def: MachineDef,
  profile: Profile = DESKTOP,
  invariants: readonly Pred[] = [],
  effects: Effects = NO_EFFECTS
): MachineIssue[] {
  const issues: MachineIssue[] = [];
  const rows = def.transitions;
  const table = new MachinePaths(def, { profile: ANY_INPUT, assume: invariants, effects });
  const on = new MachinePaths(def, { profile, assume: invariants, effects });
  const push = (kind: MachineIssue["kind"], subject: string, message: string, sure: boolean) =>
    issues.push(sure ? { kind, subject, message } : { kind, subject, message, undecided: true });

  for (const t of rows) {
    if (!knownEvent(t.on)) {
      issues.push({
        kind   : "unknown-event",
        subject: transitionText(t),
        message: `${t.on} is not an event a host sends, so no profile can say whether it occurs`,
      });
    }
  }

  rows.forEach((t, i) => {
    const subject = transitionText(t);
    // a row out of a state nothing reaches is reported with its state
    if (!table.reached(t.from)) {
      return;
    }
    const verdict = table.fires(i);
    if (verdict === "no") {
      const { kind, message } = neverMessage(table, i, invariants);
      push(kind, subject, message, true);
      return;
    }
    if (verdict === "unknown") {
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
        : satisfiable(and(...on.factsAt(t.from), t.when ?? always), assume).status === "no"
          ? `the guard can never hold with ${profile.name} input`
          : `with ${profile.name} input an earlier row always fires first`,
    });
  });

  const back = on.mayReturn();
  const surelyBack = on.surelyReturns();
  for (const state of statesOf(def)) {
    const reach = table.stateReach(state);
    if (reach !== "yes") {
      push(
        "unreachable-state",
        state,
        reach === "no"
          ? `no sequence of events leads to the state ${state}`
          : `could not decide whether a sequence of events leads to the state ${state}: ${table.stateReason(state)}`,
        reach === "no"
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
        unsure === ""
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
        unsure === ""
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
  const handlers = new Set(rows.flatMap((t) => (t.does === undefined ? [] : [t.does])));
  for (const name of handlers) {
    const anywhere = verdictsOf(table, (t) => t.does === name);
    const here = verdictsOf(on, (t) => t.does === name);
    if (anywhere.some((v) => v !== "no") && here.every((v) => v === "no")) {
      push(
        "lost-behaviour",
        name,
        `no row that does ${name} can fire with ${profile.name} input`,
        true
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
    if (verdicts.every((v) => v === "no")) {
      push("unreachable-command", command, `no row that runs ${command} can fire`, true);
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
