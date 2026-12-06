import { startCommand, type Profile } from "./machine";
import { type Definition, type Model, type Rule, type Waiver, type Snapshot } from "./model";
import { and, eq, not, or, type Pred } from "./predicate";
import { relevantTo } from "./solve";
import { type TraceEvent } from "./trace";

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
  /**
   * Names the invariants a proof rests on, and the handler and command declarations and the
   * exclusive gestures a proof or a refutation of a machine rests on. The result is only as good
   * as they are.
   */
  readonly given?: readonly string[];
  /** Names declarations a violation may have broken, besides its own rule. */
  readonly breaks?: readonly string[];
  /** Names the instances whose state the finding read, where it read the state of one. */
  readonly instance?: string;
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
export interface Assumption {
  readonly id: string;
  readonly pred: Pred;
}

/** What every rule is checked against. */
export interface Frame {
  readonly model: Model;
  readonly profile: Profile;
  readonly assumptions: readonly Assumption[];
  readonly assume: readonly Pred[];
  readonly evidence: Evidence;
}

/** Names the assumptions of the profile, which a trace tests like an invariant. */
export function profileId(profile: Profile): string {
  return `profile:${profile.name}`;
}

/**
 * Names the invariants and the profile assumptions that bear on a question, so that a proof can
 * say what it rests on.
 */
export function restsOn(frame: Frame, preds: readonly Pred[]): string[] {
  const used = new Set(relevantTo(preds, [...frame.assume, ...frame.profile.assume]));
  const ids = frame.assumptions.filter((entry) => used.has(entry.pred)).map((entry) => entry.id);
  return frame.profile.assume.some((pred) => used.has(pred))
    ? [...ids, profileId(frame.profile)]
    : ids;
}

/** Names the claim that a command runs exactly where its `requires` holds. */
export function requiresId(command: string): string {
  return `requires:${command}`;
}

/** Names the claim that a machine's handler writes only what the machine declares for it. */
export function handlerWritesId(machine: string, handler: string): string {
  return `handler-writes:${machine}.${handler}`;
}

/**
 * Names the claim that a command writes only what it declares. A machine's facts are kept or
 * killed by the declared writes of the commands its rows run or start on.
 */
export function commandWritesId(command: string): string {
  return `command-writes:${command}`;
}

/**
 * Names the command declarations a verdict about some machines rests on: those of every command a
 * row of the machines runs or starts on. A command that declares no writes is no declaration.
 */
export function commandClaimsOf(model: Model, machines: readonly string[]): string[] {
  const ids = machines.flatMap((id) =>
    (model.machines.get(id)?.transitions ?? []).flatMap((t) => [t.command, startCommand(t.on)])
  );
  return [...new Set(ids)]
    .filter((id) => id !== undefined && model.commands.get(id)?.writes !== undefined)
    .map((id) => commandWritesId(id!));
}

/**
 * Names the handler declarations of writes that a walk of the machines' paths reads: those of the
 * handlers a row of each machine fires.
 */
export function handlerClaimsOf(model: Model, machines: readonly string[]): string[] {
  return machines.flatMap((id) => {
    const def = model.machines.get(id);
    const used = new Set(def?.transitions.flatMap((t) => (t.does === undefined ? [] : [t.does])));
    return Object.keys(def?.writes ?? {})
      .filter((name) => used.has(name))
      .map((name) => handlerWritesId(id, name));
  });
}

/**
 * Names the assumption that while a machine is away from its start state, no input taken by
 * anything else changes declared state. Facts carried from one event of a gesture to a later one
 * hold only under it.
 */
export function exclusiveGestureId(machine: string): string {
  return `exclusive-gesture:${machine}`;
}

/** States a definition as a predicate: the term is true exactly when its predicate holds. */
export function definitionPred(definition: Definition): Pred {
  const { term, is } = definition;
  return or(and(eq(term, true), is), and(eq(term, false), not(is)));
}
