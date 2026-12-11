import { nodeId, type Model } from "./model";
import { type Term } from "./predicate";
import { familyOf } from "./presence";
import { type TraceEvent } from "./trace";
import { unknownTaker } from "./trace_forms";

// What an input declares it writes, which `keeps.exceptWrites` leaves out and an event
// pattern's `writes` matches on, so that the two always agree; with the machine rows it reads

/** Stands for the handler of an input that a machine took while the trace names no row. */
export const UNNAMED_ROW = "";

/** Stands for what took an input with no command, when what it writes is not known. */
export const UNKNOWN_TAKER = "\u0000taker";

/**
 * Tells whether a machine held an input with no row matching: it names the machine, names no
 * step and no command, and ran nothing. The machine stayed where it was.
 */
export function noRowMatched(event: TraceEvent): boolean {
  return (
    event.step === undefined &&
    event.takenBy.startsWith("machine ") &&
    !event.ran &&
    event.command === undefined
  );
}

/** Tells whether a machine took an input and ran something, while the trace names no row. */
export function unnamedRow(event: TraceEvent): boolean {
  return event.step === undefined && event.takenBy.startsWith("machine ") && !noRowMatched(event);
}

/** Names the handler of the machine row an input fired, with its declared writes if it has them. */
export function rowHandler(
  model: Model,
  event: TraceEvent
):
  | { readonly machine: string; readonly name: string; readonly writes?: readonly Term[] }
  | undefined {
  const step = event.step;
  const def = step === undefined ? undefined : model.machines.get(step.machine);
  const name = step === undefined ? undefined : def?.transitions[step.row]?.does;
  return def === undefined || name === undefined
    ? undefined
    : { machine: def.id, name, writes: def.writes?.[name] };
}

/** What an input declares it writes. */
export type InputWrites =
  | {
      /** The input's command declares no writes, so what it writes is not known. */
      readonly undeclared: true;
    }
  | {
      /**
       * The command's writes and its row handler's, or, with no command, the writes of what took
       * the input, as `takerWrites` reads them.
       */
      readonly terms: readonly Term[];
      /** The handler of the machine row that ran the command. */
      readonly handler?: string;
      /**
       * A handler that declares no writes, `UNNAMED_ROW` when the trace names no row, or
       * `UNKNOWN_TAKER` when an input with no command was taken by something whose writes are not
       * known.
       */
      readonly unknownHandler?: string;
    };

/** Reads what an input declares it writes, from its command or from what took it. */
export function declaredWrites(model: Model, event: TraceEvent): InputWrites {
  if (event.command === undefined) {
    const terms = takerWrites(model, event);
    return terms === undefined ? { terms: [], unknownHandler: UNKNOWN_TAKER } : { terms };
  }
  const writes = model.commands.get(event.command)?.writes;
  if (writes === undefined) {
    return { undeclared: true };
  }
  const own = rowHandler(model, event);
  const terms = [...writes, ...(own?.writes ?? [])];
  // a machine took the input and the trace names no row, so its handler is not known
  const unknownHandler = unnamedRow(event)
    ? UNNAMED_ROW
    : own !== undefined && own.writes === undefined
      ? own.name
      : undefined;
  return {
    terms,
    ...(own === undefined ? {} : { handler: own.name }),
    ...(unknownHandler === undefined ? {} : { unknownHandler }),
  };
}

/**
 * What took an input with no command declares it writes: undefined where it has a handler that
 * declares nothing, where the trace does not say what took it or which row ran, or where the model
 * has no such row or the row names a command the input does not record.
 */
function takerWrites(model: Model, event: TraceEvent): readonly Term[] | undefined {
  const space = event.takenBy.indexOf(" ");
  const word = space < 0 ? event.takenBy : event.takenBy.slice(0, space);
  const named = event.takenBy.slice(space + 1);
  switch (word) {
    case "nothing":
    case "focus":
    case "opener":
      return [];
    case "machine": {
      if (noRowMatched(event)) {
        return [];
      }
      if (unnamedRow(event) || rowUnplaced(model, event) !== undefined) {
        return undefined;
      }
      // a row with no handler and no command runs nothing of the app's
      const own = rowHandler(model, event);
      return own === undefined ? [] : own.writes;
    }
    case "keymap":
      // the model declares no writes for a keymap's own handler
      return event.ran ? undefined : [];
    case "control":
    case "field":
      return model.nodes.get(named)?.writes;
    default:
      return undefined;
  }
}

/**
 * Says why the model cannot place the machine row a step names: it has no such machine or row, or
 * the row has no handler and names a command the input does not record. Undefined where it can.
 */
function rowUnplaced(model: Model, event: TraceEvent): string | undefined {
  const step = event.step;
  if (step === undefined) {
    return undefined;
  }
  const row = model.machines.get(step.machine)?.transitions[step.row];
  if (row === undefined) {
    return `the model has no row ${step.row} of ${step.machine}`;
  }
  return row.does === undefined && row.command !== undefined && event.command === undefined
    ? `row ${step.row} of ${step.machine} names the command ${row.command}, which the input does not record`
    : undefined;
}

/**
 * Says what nothing of the model declares about the row a machine took an input with: no row
 * matched, the trace names no row, the model cannot place it, the row has no handler, or the
 * handler declares no writes. Undefined where the handler declares writes.
 */
export function machineRowText(model: Model, event: TraceEvent): string | undefined {
  const machine = event.takenBy.slice("machine ".length);
  if (noRowMatched(event)) {
    return `no row of ${machine} matched the input`;
  }
  if (unnamedRow(event)) {
    return `the trace does not name the row of ${machine} that ran`;
  }
  const unplaced = rowUnplaced(model, event);
  if (unplaced !== undefined) {
    return unplaced;
  }
  const step = event.step!;
  const own = rowHandler(model, event);
  if (own === undefined) {
    return `row ${step.row} of ${step.machine} has no handler`;
  }
  return own.writes === undefined
    ? `the handler ${own.name} of ${own.machine} declares no writes`
    : undefined;
}

/** Says why a control or field declares no writes: it has none, is a family's member, or has no node. */
export function unknownNodeText(model: Model, word: "control" | "field", id: string): string {
  if (model.nodes.has(id)) {
    return `the ${word} ${id} declares no writes`;
  }
  const family = familyOf(model, id);
  return family?.member !== undefined
    ? `the ${word} ${id} is a member of the family ${nodeId({ scope: family.family.scope, key: family.family.pattern })}, and a family declares no writes`
    : `the model has no node ${id}`;
}

/** Says why what took an input with no command has writes that are not known. */
export function unknownTakerText(model: Model, event: TraceEvent): string {
  const space = event.takenBy.indexOf(" ");
  const word = space < 0 ? event.takenBy : event.takenBy.slice(0, space);
  const named = event.takenBy.slice(space + 1);
  switch (word) {
    case "machine":
      return (
        machineRowText(model, event) ?? `nothing of the model declares what ${named} may change`
      );
    case "control":
    case "field":
      return unknownNodeText(model, word, named);
    case "raw":
      return `${event.takenBy} took it, in code the model cannot read`;
    default:
      return (
        unknownTaker(event) ?? `nothing of the model declares what ${event.takenBy} may change`
      );
  }
}

/**
 * Tells whether the declared writes of what took an input include one of `terms`. With a command,
 * they are the command's and its row handler's, the set `keeps.exceptWrites` leaves out, and a
 * command that refused the input still matches. With none, they are those of the control, field
 * or machine row that took it. Returns undefined where they are not known: an undeclared command
 * or handler, a control or field that declares no writes, a keymap's handler, an unnamed row, a
 * row the model cannot place, a raw taker or an unknown one.
 */
export function writesMatch(
  model: Model,
  terms: readonly Term[],
  event: TraceEvent
): boolean | undefined {
  const paths = new Set(terms.map((term) => term.path));
  const hits = (writes: readonly Term[]) => writes.some((term) => paths.has(term.path));
  if (event.command === undefined) {
    const writes = takerWrites(model, event);
    return writes === undefined ? undefined : hits(writes);
  }
  const declared = declaredWrites(model, event);
  if ("undeclared" in declared) {
    return undefined;
  }
  if (hits(declared.terms)) {
    return true;
  }
  return declared.unknownHandler === undefined ? false : undefined;
}
