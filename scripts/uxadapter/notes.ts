import type { MachineStep } from "../uxmodel/machine";
import type { Term } from "../uxmodel/predicate";

/**
 * What an app tells a recorder during an input: the machine row it fired and who holds the input.
 * Imports nothing at runtime, so an app may call these from its own code: with no recorder
 * running, each is one test of an unset variable.
 */

/** What receives the notes: the running recorder. */
export interface NoteSink {
  noteStep(step: MachineStep, facts?: ReadonlyMap<Term, unknown>): void;
  noteOwner(machine: string | undefined): void;
}

let sink: NoteSink | undefined;

/** Sets the recorder that hears the notes; undefined stops them. */
export function setNoteSink(next: NoteSink | undefined): void {
  sink = next;
}

/** Notes the machine row the input being handled fired, and the facts computed for it. */
export function noteStep(step: MachineStep, facts?: ReadonlyMap<Term, unknown>): void {
  sink?.noteStep(step, facts);
}

/** Notes the machine that holds the input from now on; undefined once none does. */
export function noteOwner(machine: string | undefined): void {
  sink?.noteOwner(machine);
}
