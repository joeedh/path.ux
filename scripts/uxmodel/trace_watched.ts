import { type Term } from "./predicate";
import { type TraceEvent } from "./trace";
import { type Tally } from "./trace_parts";

/**
 * Holds one input to telling the watchers of a watched term. A term with one value for each
 * instance is told about as `path@<instance id>`, for every instance whose value changed, the
 * input's own included. A plain path for such a term does not say which instance it was about,
 * so it covers no change and leaves a doubt where it might have; the input's own instance is not
 * assumed. `changed` and `missing` are read off the input's projected states, where the input's
 * own instance has the plain path and every other instance `path@<id>`.
 */
export function watchedChange(
  term: Term,
  event: TraceEvent,
  at: string,
  compared: { readonly changed: readonly string[]; readonly missing: readonly string[] },
  watched: Tally,
  open: string | undefined
) {
  const fault = (message: string) => {
    if (open === undefined) {
      watched.faults.push(message);
    } else {
      watched.doubts.push(`${message}, but ${open}, so this is not taken as a fault`);
    }
  };
  const path = term.path;
  // each recorded spelling of the term in the projected states, and the spelling a notification uses
  const spelled = (seen: string): string | undefined =>
    term.instanceOf === undefined
      ? seen === path
        ? path
        : undefined
      : seen === path
        ? event.instance === undefined
          ? undefined
          : `${path}@${event.instance}`
        : seen.startsWith(`${path}@`)
          ? seen
          : undefined;
  const vague = term.instanceOf !== undefined && event.notified.includes(path);
  for (const seen of compared.changed) {
    const told = spelled(seen);
    if (told === undefined) {
      continue;
    }
    watched.checked += open === undefined ? 1 : 0;
    if (event.notified.includes(told)) {
      // the change may be another input's, so it is a doubt rather than a check
      if (open !== undefined) {
        watched.doubts.push(
          `${at}: ${told} changed and its watchers were told, but ${open}, so this is not counted`
        );
      }
      continue;
    }
    if (vague) {
      watched.doubts.push(
        `${at}: ${told} changed, and the notification ${path} names no instance, so whether its watchers were told is not known`
      );
    } else {
      fault(`${at}: ${told} changed and its watchers were not told`);
    }
  }
  for (const seen of compared.missing) {
    const told = spelled(seen);
    if (told !== undefined && !event.notified.includes(told)) {
      watched.doubts.push(
        `${at}: its watchers were not told, and ${told} was recorded on one side only and not compared`
      );
    }
  }
}
