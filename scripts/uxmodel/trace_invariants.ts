import { type Finding } from "./check";
import { everyInstance, predReadsInstance } from "./instances";
import { evalRecorded, predText, termsOf, type Pred } from "./predicate";
import { type TraceState } from "./trace";
import { summarize, tally } from "./trace_parts";
import { type TraceInput, type TraceRun } from "./trace_run";
import { openAfter, openBefore } from "./trace_settle";
import { compareStates } from "./trace_values";

/** A predicate that has to hold in every recorded state. */
export interface TraceInvariant {
  readonly id: string;
  readonly pred: Pred;
  readonly subject?: string;
}

/** Tests each invariant in every state the trace records. */
export class InvariantCheck {
  private readonly _held;

  constructor(
    private readonly _run: TraceRun,
    private readonly _invariants: readonly TraceInvariant[]
  ) {
    this._held = new Map(_invariants.map((invariant) => [invariant.id, tally()]));
  }

  read(input: TraceInput) {
    const { event, previous } = input;
    // a before-state is tested unless it repeats the previous after-state, and a state missing a
    // term tests nothing
    const repeat = previous === undefined ? undefined : compareStates(previous.after, event.before);
    const fresh = repeat === undefined || repeat.changed.length > 0 || repeat.missing.length > 0;
    for (const invariant of this._invariants) {
      if (fresh) {
        this._test(invariant, `before ${input.at}`, event.before, openBefore(event));
      }
      this._test(invariant, `after ${input.at}`, event.after, openAfter(event));
    }
  }

  private _test(
    invariant: TraceInvariant,
    when: string,
    values: TraceState,
    moving: string | undefined
  ) {
    const entry = this._held.get(invariant.id)!;
    if (moving !== undefined) {
      entry.doubts.push(`${when}: not tested, because ${moving}`);
      return;
    }
    // an invariant over the state of an instance holds in every instance the state records
    const each = predReadsInstance(invariant.pred);
    const states = each ? everyInstance(this._run.model, values) : [{ state: values }];
    for (const { label, state } of states) {
      const where = label === undefined ? "" : ` in ${label}`;
      const ok = evalRecorded(invariant.pred, state.values);
      if (ok !== undefined) {
        entry.checked++;
      } else if (each && invariant.id.startsWith("definition:")) {
        // a definition of an instance's state is never skipped without a word
        const unread = termsOf(invariant.pred).filter((term) => !state.values.has(term));
        entry.doubts.push(
          `${when}${where}: tested nothing, as the state records no value of ${unread.map((term) => term.path).join(", ")}`
        );
      }
      if (ok === false) {
        entry.faults.push(`${when}${where}: ${predText(invariant.pred)} does not hold`);
      }
    }
  }

  findings(): Finding[] {
    return this._invariants.flatMap((invariant) =>
      summarize(
        invariant.id,
        invariant.subject ?? predText(invariant.pred),
        this._held.get(invariant.id)!,
        "held",
        "state(s)"
      )
    );
  }
}
