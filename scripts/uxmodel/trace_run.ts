import { unknownInstance } from "./instances";
import { type Model } from "./model";
import { type TraceEvent } from "./trace";
import { type Tally } from "./trace_parts";
import { openAcross } from "./trace_settle";
import { compareStates } from "./trace_values";

// what the checks of traceFindings share: the run, one input as each of them reads it, and the
// words they have in common

export interface TraceRun {
  readonly model: Model;
  readonly trace: readonly TraceEvent[];
  /** The paths of the terms a definition gives, which change with what they are derived from. */
  readonly derived: ReadonlySet<string>;
}

/** One recorded input, with its two states compared. */
export interface TraceInput {
  readonly index: number;
  /** The input as a finding names it. */
  readonly at: string;
  readonly event: TraceEvent;
  readonly previous: TraceEvent | undefined;
  readonly changed: readonly string[];
  readonly missing: readonly string[];
  readonly compared: number;
  /**
   * Why the change across the input is not attributed to it, where a state on either side was
   * moving.
   */
  readonly open: string | undefined;
}

export function startRun(model: Model, trace: readonly TraceEvent[]): TraceRun {
  const derived = new Set(model.definitions.map((definition) => definition.term.path));
  return { model, trace, derived };
}

export const inputText = (index: number, event: TraceEvent) => `input ${index} (${event.input})`;

export function readInput(run: TraceRun, index: number): TraceInput {
  const event = run.trace[index];
  return {
    index,
    at: inputText(index, event),
    event,
    previous: run.trace[index - 1],
    ...compareStates(event.before, event.after),
    open: openAcross(event),
  };
}

/** Files a fault, or only a doubt where it was read across a state that had not settled. */
export function fault(into: Tally, message: string, open: string | undefined) {
  if (open === undefined) {
    into.faults.push(message);
  } else {
    into.doubts.push(`${message}, but ${open}, so this is not taken as a fault`);
  }
}

export const notCompared = (paths: readonly string[]) =>
  `${paths.join(", ")} ${paths.length === 1 ? "was" : "were"} recorded on one side only and not compared`;

export const noInstance = (event: TraceEvent, paths: readonly string[]) =>
  `${paths.join(", ")} changed, and ${unknownInstance(event)}, so whether it wrote its own instance's state is not known`;
