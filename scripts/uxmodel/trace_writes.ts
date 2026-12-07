import { unsureWrites } from "./instances";
import { type Model } from "./model";
import { type Term } from "./predicate";
import { type TraceEvent } from "./trace";
import { boundWrite } from "./trace_parts";

// What an input declares it writes, which `keeps.exceptWrites` leaves out and an event
// pattern's `writes` matches on, so that the two always agree; with the machine rows it reads

/** Stands for the handler of an input that a machine took while the trace names no row. */
export const UNNAMED_ROW = "";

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
       * The command's writes and its row handler's, or, with no command, the writes of the bound
       * control that took the input.
       */
      readonly terms: readonly Term[];
      /** The handler of the machine row that ran the command. */
      readonly handler?: string;
      /** A handler that declares no writes, or `UNNAMED_ROW` when the trace names no row. */
      readonly unknownHandler?: string;
      /** The copies of instanced terms that an input naming no instance may have written. */
      readonly unsure: ReadonlySet<string>;
    };

/** Reads what an input declares it writes, from its command or from the bound control that took it. */
export function declaredWrites(model: Model, event: TraceEvent): InputWrites {
  if (event.command === undefined) {
    const terms = boundWrite(model, event) ?? [];
    return { terms, unsure: unsureWrites(event, terms) };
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
    unsure: unsureWrites(event, terms),
  };
}

/**
 * What took an input with no command declares it writes: undefined where it has a handler that
 * declares nothing, or where the trace does not say what took it or which row ran.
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
      if (unnamedRow(event)) {
        return undefined;
      }
      // a row with no handler runs nothing of the app's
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
 * Tells whether the declared writes of what took an input include one of `terms`. With a command,
 * they are the command's and its row handler's, the set `keeps.exceptWrites` leaves out, and a
 * command that refused the input still matches. With none, they are those of the control, field
 * or machine row that took it. Returns undefined where they are not known: an undeclared command
 * or handler, a keymap's handler, an unnamed row, a raw taker or an unknown one.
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
