import { type Finding } from "./check_frame";
import { concernsOf, type Concerns } from "./check_touch";
import { keyCandidates } from "./keys";
import { type Model } from "./model";
import { evalRecorded, termsOf, type Pred, type Term } from "./predicate";
import { type TraceEvent } from "./trace";

export interface Tally {
  checked: number;
  readonly faults: string[];
  readonly doubts: string[];
  /** Names declarations the faults may have broken, besides the tally's own rule. */
  readonly breaks: string[];
  /** Names the declarations a fault rests on, keyed by its message. */
  readonly given: Map<string, readonly string[]>;
  /** What each fault concerns in the model, keyed by its message, where it can be said. */
  readonly concerns: Map<string, Concerns>;
}

export function summarize(
  rule: string,
  subject: string,
  tally: Tally,
  what: string,
  unit = "input(s)"
): Finding[] {
  const out: Finding[] = [];
  const breaks = tally.breaks.length > 0 ? { breaks: [...new Set(tally.breaks)] } : {};
  for (const message of tally.faults) {
    const given = tally.given.get(message);
    const finding: Finding = {
      rule,
      status: "violated",
      tier  : "trace",
      subject,
      message,
      ...breaks,
      ...(given === undefined ? {} : { given }),
    };
    const concerns = tally.concerns.get(message);
    if (concerns !== undefined) {
      concernsOf.set(finding, concerns);
    }
    out.push(finding);
  }
  for (const message of tally.doubts) {
    out.push({ rule, status: "unverified", tier: "trace", subject, message });
  }
  if (out.length === 0 && tally.checked > 0) {
    out.push({
      rule,
      status: "observed",
      tier  : "trace",
      subject,
      message: `${what} in each of ${tally.checked} recorded ${unit}`,
    });
  }
  return out;
}

export const tally = (): Tally => ({
  checked : 0,
  faults  : [],
  doubts  : [],
  breaks  : [],
  given   : new Map(),
  concerns: new Map(),
});

/** Lists the state terms given, with the terms each derived term among them is derived from. */
export function closure(model: Model, terms: readonly Term[]): Set<Term> {
  const out = new Set<Term>();
  const queue = [...terms];
  while (queue.length > 0) {
    const term = queue.pop()!;
    if (term.fact || out.has(term)) {
      continue;
    }
    out.add(term);
    const is = model.definitions.find((definition) => definition.term === term)?.is;
    if (is !== undefined) {
      queue.push(...termsOf(is));
    }
  }
  return out;
}

/** What the input tells about the handler of a fired `command:` row, which ran after its guard. */
export interface StartHandler {
  /** The terms the handler declares it writes, or `none` when the row runs no handler. */
  readonly writes: readonly Term[] | "none" | undefined;
  /** True when the input changed, or may have changed, state outside both declarations. */
  readonly doubted: boolean;
  /** The terms the command declares it writes. */
  readonly command: readonly Term[] | undefined;
  readonly changed: readonly string[];
}

/**
 * Answers a guard of a `command:` row, which the host reads after the command ran and before the
 * fired row's handler ran, from the state the trace records after both. That state answers only
 * when the handler declares writes that leave what the guard reads alone, the input does not put
 * that declaration in doubt, and the command declares every change the input made to what the
 * guard reads. Otherwise the answer is `hidden`, with the reason.
 */
export function startGuard(
  model: Model,
  handler: StartHandler,
  pred: Pred,
  after: ReadonlyMap<Term, unknown>
): boolean | { readonly hidden: string } | undefined {
  const reads = closure(model, termsOf(pred));
  const { writes } = handler;
  if (writes !== "none" && reads.size > 0) {
    const own = writes === undefined ? undefined : closure(model, writes);
    const declared = closure(model, handler.command ?? []);
    const unexplained = [...reads]
      .filter((term) => handler.changed.includes(term.path) && !declared.has(term))
      .map((term) => term.path);
    if (own === undefined) {
      return { hidden: "declares no writes" };
    }
    if ([...reads].some((term) => own.has(term))) {
      return { hidden: "may write what the guard reads" };
    }
    if (handler.doubted) {
      return { hidden: "declares writes that the same input puts in doubt" };
    }
    if (unexplained.length > 0) {
      return {
        hidden: `leaves the guard alone, while ${unexplained.join(", ")} changed and the command does not declare it`,
      };
    }
  }
  return evalRecorded(pred, undefined, after);
}

/** Names the terms a predicate reads that a recorded state lacks. */
export function unrecorded(
  pred: Pred,
  ...sources: (ReadonlyMap<Term, unknown> | undefined)[]
): string {
  return termsOf(pred)
    .filter((term) => !sources.some((source) => source?.has(term)))
    .map((term) => term.path)
    .join(", ");
}

/**
 * Answers which keymap takes a key in one recorded state. Returns `unread` with the missing terms
 * when a keymap condition that has to be read before the answer reads a term not recorded.
 */
export function recordedKey(
  model: Model,
  scope: string,
  chord: string,
  values: ReadonlyMap<Term, unknown>
): { keymap?: string; unread?: string; inert?: true } {
  for (const candidate of keyCandidates(model, scope, chord)) {
    const applies = evalRecorded(candidate.when, values);
    if (applies === undefined) {
      return { unread: unrecorded(candidate.when, values) };
    }
    if (applies) {
      return { keymap: candidate.keymap, ...(candidate.inert ? { inert: true as const } : {}) };
    }
  }
  return {};
}

/**
 * Names the terms a bound control writes, for an input that such a control took with no command.
 * Returns undefined for every other input.
 */
export function boundWrite(model: Model, event: TraceEvent): readonly Term[] | undefined {
  const control = "control ";
  return event.command === undefined && event.takenBy.startsWith(control)
    ? model.nodes.get(event.takenBy.slice(control.length))?.writes
    : undefined;
}
