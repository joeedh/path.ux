import { commandWritesId, handlerWritesId } from "./check_frame";
import { unsureWrites } from "./instances";
import { nodeId, writesText, type Model } from "./model";
import { familyOf } from "./presence";
import { type TraceEvent } from "./trace";
import { type Tally } from "./trace_parts";
import { type TraceHit } from "./trace_rules";
import { noRowMatched, rowHandler, unnamedRow } from "./trace_writes";

// the parts of conformance.declared-change that hold an input with no command to what took it,
// and that leave out an input another check judges

/** One recorded input, as `conformance.declared-change` reads it. */
export interface DeclaredInput {
  readonly at: string;
  readonly event: TraceEvent;
  readonly changed: readonly string[];
  readonly missing: readonly string[];
  readonly compared: number;
  readonly open: string | undefined;
}

/** The words and the fault rule `traceFindings` shares with the input's check. */
export interface DeclaredWords {
  readonly derived: ReadonlySet<string>;
  readonly fault: (into: Tally, message: string, open: string | undefined) => void;
  readonly notCompared: (paths: readonly string[]) => string;
  readonly noInstance: (paths: readonly string[]) => string;
}

/**
 * Holds an input with no command to what took it: a control or field to its node's writes, and
 * any other taker that declares nothing to a doubt. Returns whether the input was compared.
 */
export function takerChange(
  model: Model,
  declared: Tally,
  input: DeclaredInput,
  words: DeclaredWords
): boolean {
  const { at, event, changed, missing, compared, open } = input;
  const { derived, fault, notCompared, noInstance } = words;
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
      declared.doubts.push(`${at}: ${noInstance(untold)}`);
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
export function judgedElsewhere(
  hit: TraceHit | undefined,
  own: ReturnType<typeof rowHandler>,
  handlerStray: readonly string[]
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
  return own !== undefined && handlerStray.length > 0
    ? {
        paths: handlerStray,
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
    const { word, id } = taker;
    if (model.nodes.has(id)) {
      return `the ${word} ${id} declares no writes, ${unsaid}`;
    }
    const family = familyOf(model, id);
    return family?.member !== undefined
      ? `the ${word} ${id} is a member of the family ${nodeId({ scope: family.family.scope, key: family.family.pattern })}, and a family declares no writes, ${unsaid}`
      : `the model has no node ${id}, ${unsaid}`;
  }
  const space = event.takenBy.indexOf(" ");
  const word = space < 0 ? event.takenBy : event.takenBy.slice(0, space);
  if (word === "machine") {
    const machine = event.takenBy.slice(space + 1);
    if (noRowMatched(event)) {
      return `no row of ${machine} matched the input`;
    }
    if (unnamedRow(event)) {
      return `the trace does not name the row of ${machine} that ran`;
    }
    const step = event.step!;
    const row = model.machines.get(step.machine)?.transitions[step.row];
    const own = rowHandler(model, event);
    if (row === undefined) {
      return `the model has no row ${step.row} of ${step.machine}`;
    }
    if (own === undefined) {
      return row.command === undefined
        ? `row ${step.row} of ${step.machine} has no handler`
        : `row ${step.row} of ${step.machine} names the command ${row.command}, which the input does not record`;
    }
    return own.writes === undefined
      ? `the handler ${own.name} of ${own.machine} declares no writes`
      : undefined;
  }
  return word === "keymap" || word === "focus" || word === "opener"
    ? `nothing of the model declares what ${event.takenBy} may change`
    : undefined;
}
