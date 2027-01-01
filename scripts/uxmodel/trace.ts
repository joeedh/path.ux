import { type Finding } from "./check";
import { type MachineStep } from "./machine";
import { type Model } from "./model";
import { type Term } from "./predicate";
import { commandWrites, OpaqueReads } from "./trace_commands";
import { DeclaredChange } from "./trace_declared";
import { traceFormFindings } from "./trace_forms";
import { exclusiveGestures } from "./trace_gestures";
import { HandlerWrites } from "./trace_handlers";
import { InvariantCheck, type TraceInvariant } from "./trace_invariants";
import { bareKeysDoubt, keyDispatch, type BareKeys } from "./trace_keys";
import { MachineCheck } from "./trace_machines";
import { summarize, tally } from "./trace_parts";
import { readInput, startRun } from "./trace_run";
import { markSettling, type Waiting } from "./trace_settle";
import { watchedChange } from "./trace_watched";

/** Holds what a host could observe about itself at one moment. */
export interface TraceState {
  readonly values: ReadonlyMap<Term, unknown>;
  /** Whether each command would run. */
  readonly enabled: ReadonlyMap<string, boolean>;
  /** The node id of the text input that has focus. */
  readonly focus?: string;
  /**
   * The id of the machine that holds the input, where that machine is of no instanced scope. A
   * machine of an instanced scope holds the input of one instance, and is named on that
   * instance's record; see `inputOwner`.
   */
  readonly owner?: string;
  /**
   * Whether each control with a presence condition exists while its scope is shown, by node id,
   * family members included, as a snapshot's `present` says it. A control whose scope is not
   * shown is left out, and one left out is not compared.
   */
  readonly present?: ReadonlyMap<string, boolean>;
  /** Every instance of an instanced scope that exists, as a snapshot's `instances` says. */
  readonly instances?: readonly InstanceState[];
  /** The instance in use, in whose context the answers in `enabled` were given. */
  readonly activeInstance?: string;
  /**
   * The commands the host had asked whether they may run and had no answer from yet. Such a
   * command is not in `enabled`.
   */
  readonly pending?: ReadonlySet<string>;
  /** The scopes on screen, as a snapshot's `openScopes` says; absent where the host kept none. */
  readonly openScopes?: readonly string[];
}

/** One instance of an instanced scope at one moment of a trace. */
export interface InstanceState {
  readonly id: string;
  readonly scope: string;
  readonly values: ReadonlyMap<Term, unknown>;
  /** The answers a host records here, as `InstanceRecord.commands` says. */
  readonly enabled?: ReadonlyMap<string, boolean>;
  /** Whether each control of the instance with a presence condition exists, by node id. */
  readonly present?: ReadonlyMap<string, boolean>;
  /** The id of the machine that holds this instance's input, while a gesture in it is open. */
  readonly owner?: string;
}

/** What the host did with one input, with its state before and after. */
export interface TraceEvent {
  /**
   * The input, as `key <chord>`, `click <node>`, `edit <node>` or `pointer <event> <node>`, or as
   * `other <event> <detail>` for one the language has no word for, which `otherInput` describes.
   */
  readonly input: string;
  /** The editor scope that was active. */
  readonly scope?: string;
  /**
   * The instance the input belongs to. An input's instance is the one in use when the input
   * arrived. A command it ran that writes a term of an instanced scope writes this instance's
   * value.
   */
  readonly instance?: string;
  /**
   * The part of the dispatch that took the input, in a spelling `trace_forms.ts` lists:
   * `nothing`, `keymap <id>`, `unknown <reason>` where the trace does not know, and so on.
   */
  readonly takenBy: string;
  readonly command?: string;
  /**
   * Whether the command ran. A modal command that has finished starting and waits for its next
   * input has run, so `ran` is true though it has not ended. An input whose tool is still running
   * otherwise has `ran` false with no refusal, and no check reads that as an outcome; see
   * `toolStillRunning`.
   */
  readonly ran: boolean;
  readonly refusal?: string;
  /**
   * The machine row the input fired. Absent with `takenBy` naming a machine, `ran` false and no
   * command, it means no row matched: the machine held the input, stayed where it was, and ran
   * nothing. Absent while something ran, it means the trace does not name the row.
   */
  readonly step?: MachineStep;
  /** The facts the host computed for a pointer event. */
  readonly facts?: ReadonlyMap<Term, unknown>;
  readonly before: TraceState;
  readonly after: TraceState;
  /**
   * The paths of the state whose watchers the host notified during the input. A term with one
   * value for each instance is named as `path@<instance id>`; see `watchedChange`.
   */
  readonly notified: readonly string[];
  /**
   * Whether the input had settled. An input has settled when, at the end of this input, nothing
   * that any input started was still running. A modal tool that has finished starting and waits
   * for its next input is not running, so a state inside a gesture can have settled. Everything
   * else still counts: a pending canRun answer, a tool before its gesture has started or after
   * its handler gave the input back, the toolstack's lock, a notification flush, a debounce timer
   * and the screen's update passes. A check reads the state after an input that had not settled as
   * unverified, and does not attribute the change across the next input either. Absent means
   * settled, which only a trace held in memory may leave unsaid: the JSON form states it on every
   * input.
   */
  readonly settled?: boolean;
  /** What an input that had not settled was still waiting on. Empty where the host does not know. */
  readonly waitingOn?: readonly Waiting[];
}

export { canonical, changedPaths, compareStates } from "./trace_values";

/**
 * Checks a recorded trace against what the model declares. These checks are not house rules:
 * each asks whether the running app did what its own registration said it would.
 */
export function traceFindings(
  model: Model,
  invariants: readonly TraceInvariant[],
  given: readonly TraceEvent[]
): Finding[] {
  const run = startRun(model, markSettling(given));
  const keys = tally();
  const bare: BareKeys = { count: 0 };
  const watched = tally();
  const writes = commandWrites(run);
  const gestures = exclusiveGestures(model, run.trace);
  const declared = new DeclaredChange(run);
  const reads = new OpaqueReads(run);
  const handlers = new HandlerWrites(run);
  const machines = new MachineCheck(run, gestures);
  const held = new InvariantCheck(run, invariants);

  for (let i = 0; i < run.trace.length; i++) {
    const input = readInput(run, i);
    const { event, at } = input;
    // the model's own answer to who takes a key has to match what the host did
    keyDispatch(model, event, at, keys, bare);
    reads.read(input);
    for (const binding of model.bindings.values()) {
      if (binding.watched) {
        watchedChange(binding.term, event, at, input, watched, input.open);
      }
    }
    const handler = handlers.read(input);
    declared.read(input, handler, writes.hits.get(i));
    machines.read(input, handler);
    held.read(input);
  }

  keys.doubts.push(...bareKeysDoubt(bare));
  return [
    ...traceFormFindings(model, run.trace),
    ...summarize("conformance.keys", "key dispatch", keys, "the declared key order decided"),
    ...declared.findings(),
    ...writes.findings,
    ...reads.findings(),
    ...summarize("conformance.watched", "state", watched, "watchers were told"),
    ...machines.findings(),
    ...handlers.findings(),
    ...held.findings(),
    ...gestures.findings,
  ];
}
