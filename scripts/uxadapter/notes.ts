import type { MachineStep } from "../uxmodel/machine";
import type { Term } from "../uxmodel/predicate";

/**
 * What an app tells a recorder during an input: the machine row it fired, an input a machine held,
 * and who holds the input. Imports nothing at runtime, so an app may call these from its own
 * code: with no recorder running, each is one test of an unset variable.
 */

/** What receives the notes: the running recorder. */
export interface NoteSink {
  noteStep(step: MachineStep, facts?: ReadonlyMap<Term, unknown>, cause?: Event): void;
  noteHeld(machine: string, cause?: Event, on?: string): void;
  noteOwner(machine: string | undefined, instance?: string): void;
}

let sink: NoteSink | undefined;

/** Sets the recorder that hears the notes; undefined stops them. */
export function setNoteSink(next: NoteSink | undefined): void {
  sink = next;
}

/**
 * Notes the machine row an input fired, and the facts computed for it. `cause` is the event that
 * fired it; without one the row goes to the input being handled. A row noted after the input's
 * record closed is recorded as a record of its own.
 */
export function noteStep(step: MachineStep, facts?: ReadonlyMap<Term, unknown>, cause?: Event) {
  sink?.noteStep(step, facts, cause);
}

/** Notes that `machine` held an input (`on`, as it names the event), which matched no row of it. */
export function noteHeld(machine: string, cause?: Event, on?: string): void {
  sink?.noteHeld(machine, cause, on);
}

/**
 * Notes the machine that holds the input of `instance` from now on; undefined once none does.
 * With no instance it is the app's one owner.
 */
export function noteOwner(machine: string | undefined, instance?: string): void {
  sink?.noteOwner(machine, instance);
}
