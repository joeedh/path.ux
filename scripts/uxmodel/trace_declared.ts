import { type Finding } from "./check";
import { commandWritesId, handlerWritesId } from "./check_frame";
import { definitionScopeProblems, unsureWrites } from "./instances";
import { writesText, type Model } from "./model";
import { type TraceEvent } from "./trace";
import { otherInput, unknownTaker } from "./trace_forms";
import { type HandlerRead } from "./trace_handlers";
import { summarize, tally, type Tally } from "./trace_parts";
import { type TraceHit } from "./trace_rules";
import { fault, noInstance, notCompared, type TraceInput, type TraceRun } from "./trace_run";
import { openBefore } from "./trace_settle";
import { compareStates } from "./trace_values";
import { machineRowText, unknownNodeText } from "./trace_writes";

/**
 * Holds every change of state to something the model declares may make it: between two inputs, in
 * an input nothing took, and in one a control, a field or a handler took without a command.
 */
export class DeclaredChange {
  private readonly _tally = tally();
  /** What is wrong with the scope of each defined term that has the wrong one, by its path. */
  private readonly _misplaced: ReadonlyMap<string, string>;

  constructor(private readonly _run: TraceRun) {
    this._misplaced = new Map(
      [...definitionScopeProblems(_run.model)].map(([term, problem]) => [term.path, problem])
    );
  }

  /** `hit` is what the input's command changed outside its writes, which its own check reports. */
  read(input: TraceInput, handler: HandlerRead, hit: TraceHit | undefined) {
    // an input counts as a test only where a state was compared: with the state after the
    // previous input, or across an input nothing declared took
    const drift = this._drift(input);
    const untaken = this._untaken(input);
    const taken = takerChange(this._run, this._tally, input);

    // a change outside a command's or a handler's writes is judged by that one's check, so this
    // check does not count the input among those where nothing changed undeclared
    const judged = judgedElsewhere(hit, handler);
    if (judged === undefined) {
      this._tally.checked += drift || untaken || taken ? 1 : 0;
    } else {
      this._tally.doubts.push(
        `${input.at}: ${judged.paths.join(", ")} changed outside what ${judged.who} declares, which ${judged.by.join(" and ")} judge${judged.by.length === 1 ? "s" : ""}, so this check does not count the input`
      );
    }
  }

  /** Reads what changed since the input before. Returns whether the two states were compared. */
  private _drift({ at, event, previous }: TraceInput): boolean {
    if (previous === undefined) {
      return false;
    }
    const { changed, missing, compared } = compareStates(previous.after, event.before);
    const gap = openBefore(event);
    // a defined term in the wrong place may change with the instance in use
    const moved = changed.filter((path) => this._misplaced.has(path));
    const drifted = changed.filter((path) => !this._misplaced.has(path));
    if (drifted.length > 0) {
      fault(this._tally, `before ${at}: ${drifted.join(", ")} changed outside any input`, gap);
    } else if (compared > 0 && gap !== undefined) {
      this._tally.doubts.push(`before ${at}: not compared, because ${gap}`);
    }
    for (const path of moved) {
      this._tally.doubts.push(
        `before ${at}: ${path} changed outside any input, and ${this._misplaced.get(path)}, so a change of the instance in use may have changed it`
      );
    }
    if (missing.length > 0) {
      this._tally.doubts.push(`before ${at}: ${notCompared(missing)}`);
    }
    return compared > 0 && gap === undefined;
  }

  /** Reads an input nothing declared took. Returns whether it was compared. */
  private _untaken({ at, event, changed, missing, compared, open }: TraceInput): boolean {
    const { doubts } = this._tally;
    // an input the language has no word for is held to no declaration of what takes it
    const other = otherInput(event);
    const raw = event.takenBy.startsWith("raw ");
    const undeclared = !other && (event.takenBy === "nothing" || raw);
    // a spelling the language does not have is reported as a problem of the trace, and only an
    // explicit unknown leaves the change unattributed
    const unknown = unknownTaker(event);
    const what = `${at}: ${changed.join(", ")} changed`;
    if (changed.length > 0 && other && event.command === undefined) {
      doubts.push(
        `${what} in an input the language has no word for, so no declaration of the model could have covered it`
      );
    } else if (changed.length > 0 && undeclared && !raw) {
      fault(this._tally, `${what} though nothing declared took it`, open);
    } else if (changed.length > 0 && raw) {
      doubts.push(`${what} in code the model cannot read`);
    } else if (changed.length > 0 && unknown !== undefined && event.command === undefined) {
      doubts.push(`${what}, and ${unknown}`);
    } else if (changed.length === 0 && undeclared && compared > 0 && open !== undefined) {
      doubts.push(`${at}: not compared, because ${open}`);
    }
    if (missing.length > 0 && undeclared) {
      doubts.push(`${at}: ${notCompared(missing)}`);
    }
    return undeclared && compared > 0 && open === undefined;
  }

  findings(): Finding[] {
    const { checked, faults, doubts } = this._tally;
    if (this._run.trace.length > 0 && checked + faults.length + doubts.length === 0) {
      return [
        {
          rule   : "conformance.declared-change",
          status : "unverified",
          tier   : "trace",
          subject: "state",
          message:
            "no recorded input was compared: an input a keymap, a command or a machine took is not tested for change, and the first input has no earlier state to compare with",
        },
      ];
    }
    return summarize(
      "conformance.declared-change",
      "state",
      this._tally,
      "no state changed undeclared"
    );
  }
}

/**
 * Holds an input with no command to what took it: a control or field to its node's writes, and
 * any other taker that declares nothing to a doubt. Returns whether the input was compared.
 */
function takerChange({ model, derived }: TraceRun, declared: Tally, input: TraceInput): boolean {
  const { at, event, changed, missing, compared, open } = input;
  // a bound control or field writes its own term, and the state derived from it, and nothing else
  const taker = boundTaker(event);
  const written = taker === undefined ? undefined : model.nodes.get(taker.id)?.writes;
  if (taker !== undefined && written !== undefined) {
    const outside = (paths: readonly string[]) =>
      paths.filter((path) => !written.some((term) => term.path === path) && !derived.has(path));
    // an input that names no instance may have written another instance's copy of its term
    const unsure = unsureWrites(event, written);
    const stray = outside(changed).filter((path) => !unsure.has(path));
    const unseen = outside(missing);
    const untold = outside(changed).filter((path) => unsure.has(path));
    if (stray.length > 0) {
      fault(
        declared,
        `${at}: ${stray.join(", ")} changed, and the ${taker.word} writes ${written.length === 0 ? "nothing" : `only ${writesText(written)}`}`,
        open
      );
    } else if (unseen.length > 0) {
      declared.doubts.push(`${at}: ${notCompared(unseen)}`);
    } else if (untold.length > 0) {
      declared.doubts.push(`${at}: ${noInstance(event, untold)}`);
    } else if (compared > 0 && open !== undefined) {
      declared.doubts.push(`${at}: not compared, because ${open}`);
    }
    return compared > 0 && open === undefined;
  }
  if (changed.length > 0 && event.command === undefined) {
    // what took the input declares nothing it may change, so the change is neither passed nor
    // charged to it
    const why = undeclaredChange(model, event, taker);
    if (why !== undefined) {
      declared.doubts.push(`${at}: ${changed.join(", ")} changed, and ${why}`);
    }
  }
  return false;
}

/**
 * Names the check that judges a change outside a command's or a handler's writes at this input,
 * with the paths and whose writes they are outside, or undefined where no other check does.
 */
function judgedElsewhere(
  hit: TraceHit | undefined,
  { own, stray }: HandlerRead
):
  | { readonly paths: readonly string[]; readonly who: string; readonly by: readonly string[] }
  | undefined {
  if (hit !== undefined) {
    return {
      paths: hit.changed,
      who  : hit.subject ?? "the command",
      by: [
        "conformance.writes",
        ...(hit.subject === undefined ? [] : [commandWritesId(hit.subject)]),
        ...(own === undefined ? [] : [handlerWritesId(own.machine, own.name)]),
      ],
    };
  }
  return own !== undefined && stray.length > 0
    ? {
        paths: stray,
        who  : `the handler ${own.name} of ${own.machine}`,
        by   : [handlerWritesId(own.machine, own.name)],
      }
    : undefined;
}

/** The control or field that took an input with no command, by its node id. */
function boundTaker(
  event: TraceEvent
): { readonly word: "control" | "field"; readonly id: string } | undefined {
  if (event.command !== undefined) {
    return undefined;
  }
  for (const word of ["control", "field"] as const) {
    if (event.takenBy.startsWith(`${word} `)) {
      return { word, id: event.takenBy.slice(word.length + 1) };
    }
  }
  return undefined;
}

/**
 * Why nothing of the model says what an input with no command may change, for a taker the other
 * checks leave alone: a control or field with no writes, a machine row with nothing declared, a
 * keymap's own handler, focus or an opener. Undefined for every other taker.
 */
function undeclaredChange(
  model: Model,
  event: TraceEvent,
  taker: { readonly word: "control" | "field"; readonly id: string } | undefined
): string | undefined {
  const unsaid = "so nothing says what it may change";
  if (taker !== undefined) {
    return `${unknownNodeText(model, taker.word, taker.id)}, ${unsaid}`;
  }
  const space = event.takenBy.indexOf(" ");
  const word = space < 0 ? event.takenBy : event.takenBy.slice(0, space);
  if (word === "machine") {
    return machineRowText(model, event);
  }
  return word === "keymap" || word === "focus" || word === "opener"
    ? `nothing of the model declares what ${event.takenBy} may change`
    : undefined;
}
