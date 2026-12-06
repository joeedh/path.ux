import { type TraceEvent } from "./trace";

/** One piece of work an input had started and that had not finished when its state was recorded. */
export type Waiting =
  | { readonly kind: "tool"; readonly command: string }
  | { readonly kind: "answer"; readonly command: string }
  | { readonly kind: "flush" }
  | { readonly kind: "timer"; readonly name?: string };

/** Says what an unsettled input was waiting on, in the words a finding uses. */
export function waitingText(waiting: readonly Waiting[]): string {
  const parts = waiting.map((entry) => {
    switch (entry.kind) {
      case "tool":
        return `the tool ${entry.command}, which was still running`;
      case "answer":
        return `an answer from ${entry.command} that was still pending`;
      case "flush":
        return "a notification flush";
      case "timer":
        return entry.name === undefined ? "a timer" : `the timer ${entry.name}`;
    }
  });
  return parts.length === 0
    ? "something the trace does not name"
    : parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

// why the states around an input may still have been changing: the one after it and the one before
interface Openness {
  readonly after?: string;
  readonly before?: string;
}

const OPEN = Symbol("open");

type Marked = TraceEvent & { readonly [OPEN]?: Openness };

function unsettled(event: TraceEvent, index: number, previous: boolean): string | undefined {
  const who = previous
    ? `the input before it, input ${index} (${event.input}),`
    : `input ${index} (${event.input})`;
  return event.settled === false
    ? `${who} had not settled when the state after it was recorded: it was waiting on ${waitingText(event.waitingOn ?? [])}`
    : undefined;
}

const marked = new WeakMap<readonly TraceEvent[], readonly TraceEvent[]>();

/**
 * Notes on each input of a trace whether the states around it had settled, so that a reader given
 * a part of the trace, or copies of its inputs, still knows. A trace whose inputs all settled is
 * returned as it is. An input that already carries a note keeps it.
 */
export function markSettling(trace: readonly TraceEvent[]): readonly TraceEvent[] {
  if (!trace.some((event) => event.settled === false)) {
    return trace;
  }
  const known = marked.get(trace);
  if (known !== undefined) {
    return known;
  }
  const out = trace.map((event, i): TraceEvent => {
    if (OPEN in event) {
      return event;
    }
    const previous = trace[i - 1];
    const open: Openness = {
      after : unsettled(event, i, false),
      before: previous === undefined ? undefined : unsettled(previous, i - 1, true),
    };
    return open.after === undefined && open.before === undefined
      ? event
      : ({ ...event, [OPEN]: open } as Marked);
  });
  marked.set(trace, out);
  marked.set(out, out);
  return out;
}

/**
 * Why the state after an input may still have been changing, or undefined when it had settled.
 * Reads the note `markSettling` left, so a trace has to pass through it first.
 */
export function openAfter(event: TraceEvent): string | undefined {
  return (event as Marked)[OPEN]?.after;
}

/** Why the state before an input may still have been changing: the input before it had not settled. */
export function openBefore(event: TraceEvent): string | undefined {
  return (event as Marked)[OPEN]?.before;
}

/** Why a change across an input cannot be attributed to it, from either side of it. */
export function openAcross(event: TraceEvent): string | undefined {
  return openAfter(event) ?? openBefore(event);
}
