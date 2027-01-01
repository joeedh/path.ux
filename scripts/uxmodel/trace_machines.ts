import { type Finding } from "./check";
import { handlerWritesId } from "./check_frame";
import { RestoringRows } from "./library";
import { startCommand, stepCheck, type MachineDef, type MachineStep } from "./machine";
import { evalRecorded, type Pred } from "./predicate";
import { toolStillRunning } from "./trace_forms";
import { copyText, type exclusiveGestures } from "./trace_gestures";
import { type HandlerRead } from "./trace_handlers";
import { startGuard, summarize, tally, unrecorded, type StartHandler } from "./trace_parts";
import { copyOf, evalTraceRule, straySurface, strayText } from "./trace_rules";
import { fault, type TraceInput, type TraceRun } from "./trace_run";
import { openAfter } from "./trace_settle";
import { noRowMatched } from "./trace_writes";

/** Walks each copy of each machine through its recorded steps, and holds every step to a row. */
export class MachineCheck {
  private readonly _tally = tally();
  /** The state each copy's last step ended in, and the input of that step. */
  private readonly _copies = new Map<string, { readonly state: string; readonly input: number }>();
  /** The machines whose copies could not be told apart. */
  private readonly _untold = new Set<string>();
  /** The machines a step on a surface that does not list them has made unreadable from there. */
  private readonly _malformed = new Set<string>();
  private readonly _unrestored;
  private readonly _unsettledCancel;

  constructor(
    private readonly _run: TraceRun,
    private readonly _gestures: ReturnType<typeof exclusiveGestures>
  ) {
    const restoring = evalTraceRule(_run.model, RestoringRows, _run.trace);
    this._unrestored = new Map(restoring.hits.map((hit) => [hit.index, hit]));
    this._unsettledCancel = new Map(restoring.unsettled.map((entry) => [entry.index, entry.why]));
  }

  read(input: TraceInput, handler: HandlerRead) {
    this._noRow(input);
    const { step } = input.event;
    if (step === undefined) {
      return;
    }
    const def = this._run.model.machines.get(step.machine);
    if (def === undefined) {
      this._tally.checked++;
      this._tally.faults.push(`${input.at}: the machine ${step.machine} is not declared`);
      return;
    }
    const copy = this._stepCopy(input, def, step);
    if (copy !== undefined) {
      this._step(input, def, step, copy, handler);
      this._copies.set(copy, { state: step.to, input: input.index });
    }
    if (!this._malformed.has(def.id)) {
      this._cancel(input, def);
    }
  }

  /** An input a machine held with no row matching leaves the machine, and state, as they were. */
  private _noRow({ at, event, changed, open }: TraceInput) {
    if (!noRowMatched(event) || changed.length === 0) {
      return;
    }
    const holder = event.takenBy.slice("machine ".length);
    const message = `${at}: ${event.takenBy} took the input with no row, and ${changed.join(", ")} changed`;
    if (this._malformed.has(holder)) {
      this._tally.doubts.push(`${message}, after a malformed step of ${holder}`);
    } else {
      fault(this._tally, message, open);
    }
  }

  /**
   * The copy of the machine that took the step, or undefined where the step cannot be checked.
   * The first step that makes the machine unreadable files the doubt.
   */
  private _stepCopy(
    { at, event }: TraceInput,
    def: MachineDef,
    step: MachineStep
  ): string | undefined {
    const stray = straySurface(this._run.model, event);
    if (this._malformed.has(def.id)) {
      return undefined;
    }
    if (stray !== undefined) {
      this._malformed.add(def.id);
      this._tally.doubts.push(
        `${at}: ${strayText(def.id, stray)}, and no later step of ${def.id} was checked`
      );
      return undefined;
    }
    if (this._untold.has(def.id)) {
      return undefined;
    }
    const copy = copyOf(this._run.model, step.machine, step.surface, event.instance);
    if (copy === undefined) {
      // each copy of a machine is walked apart, so a step that does not say which copy took it
      // leaves where the copies are unknown from there
      this._untold.add(def.id);
      this._tally.doubts.push(
        `${at}: ${def.id} has more than one copy and the step does not say which took it, so where its copies were is not known and no later step of ${def.id} was checked`
      );
    }
    return copy;
  }

  /** Holds one step to the row it names, from the state its copy was left in. */
  private _step(
    { at, event, changed }: TraceInput,
    def: MachineDef,
    step: MachineStep,
    copy: string,
    own: HandlerRead
  ) {
    const { model } = this._run;
    const out = this._tally;
    // a command: row is taken after its command ran, so its guard reads the state after it, which
    // the trace holds only after the fired row's handler ran as well
    const started = startCommand(step.on);
    const does = def.transitions[step.row]?.does;
    const writes = does === undefined ? "none" : def.writes?.[does];
    const handler: StartHandler = {
      writes,
      doubted: own.doubted,
      command: event.command === undefined ? undefined : model.commands.get(event.command)?.writes,
      changed,
    };
    let hidden: string | undefined;
    // a guard read after the command ran reads a state that may still have been moving
    const late = started === undefined ? undefined : openAfter(event);
    const last = this._copies.get(copy);
    const expected = last?.state ?? def.initial;
    // what the trace shows of the copy, and nothing about where the app's copy was
    const whence =
      last === undefined
        ? `${def.id} starts in ${def.initial}, with no step of that copy before it in the trace`
        : `the step before it for that copy (input ${last.input}) ended in ${expected}`;
    const holds = (pred: Pred) => {
      if (started === undefined) {
        return evalRecorded(pred, event.facts, event.before.values);
      }
      if (late !== undefined) {
        return undefined;
      }
      const answer = startGuard(model, handler, pred, event.after.values);
      hidden = typeof answer === "object" ? answer.hidden : undefined;
      return typeof answer === "object" ? undefined : answer;
    };
    const result = stepCheck(def, expected, step, holds, whence);

    // a tool still running when the input was recorded neither ran nor refused yet
    if (started !== undefined && toolStillRunning(event) === started) {
      out.doubts.push(
        `${at}: ${def.id} took ${step.on}, and the input was recorded with ${started}, which was still running, so whether it ran is not read`
      );
    } else if (started !== undefined && (started !== event.command || !event.ran)) {
      out.faults.push(`${at}: ${def.id} took ${step.on}, and ${started} did not run at the input`);
    } else if (result.fault !== undefined) {
      const message = result.startsAway
        ? `${at}: this step of ${copyText(model, def.id, copy)} ${result.fault}`
        : `${at}: ${def.id} ${result.fault}`;
      out.faults.push(message);
      // a guard read across a handler rests on what the handler declares it writes
      if (started !== undefined && does !== undefined && writes !== undefined) {
        out.given.set(message, [handlerWritesId(def.id, does)]);
      }
    } else if (result.unread !== undefined) {
      const why =
        late !== undefined
          ? `reads the state after ${started} ran, and ${late}`
          : hidden !== undefined
            ? `is read after ${started} ran and before the handler ${does} ran, which ${hidden}, and the trace records the state only after both`
            : `reads ${unrecorded(result.unread, event.facts, event.before.values)}, which was not recorded`;
      out.doubts.push(`${at}: a guard of ${def.id} ${why}, so the step was not checked`);
      return;
    }
    out.checked++;
  }

  /**
   * Holds a cancel to restoring what its copy changed. It answers only for its own copy, so a
   * change another input made while the copy was away leaves the comparison with the copy's start
   * unattributed.
   */
  private _cancel({ index, at }: TraceInput, def: MachineDef) {
    const out = this._tally;
    const unsettled = this._unsettledCancel.get(index);
    if (unsettled !== undefined) {
      out.doubts.push(
        `${at}: ${def.id} cancelled, and whether the cancel restored what ${def.id} changed was not compared, because ${unsettled}`
      );
      return;
    }
    const left = this._unrestored.get(index);
    if (left === undefined) {
      return;
    }
    const other = this._gestures.interposed.get(index);
    if (other !== undefined) {
      out.doubts.push(
        `${at}: ${def.id} cancelled, but ${other}, so whether the cancel restored what ${def.id} changed was not compared`
      );
      return;
    }
    // the comparison is with the state before the copy's last step from its start
    const since =
      left.since === undefined
        ? " restored"
        : ` as before input ${left.since} (${this._run.trace[left.since].input}), the last step of that copy from ${def.initial}`;
    out.faults.push(
      `${at}: ${def.id} cancelled, and ${left.changed.join(", ")} ${left.changed.length === 1 ? "is" : "are"} not${since}`
    );
  }

  findings(): Finding[] {
    return summarize("conformance.machines", "machines", this._tally, "a declared row fired");
  }
}
