import { type Finding } from "./check";
import { normalizeChord, resolveKey } from "./keys";
import { stepFault, type MachineStep } from "./machine";
import { type Model } from "./model";
import { evalPred, predText, type Pred, type Term } from "./predicate";

/** Holds what a host could observe about itself at one moment. */
export interface TraceState {
  readonly values: ReadonlyMap<Term, unknown>;
  /** Whether each command would run. */
  readonly enabled: ReadonlyMap<string, boolean>;
  /** The node id of the text input that has focus. */
  readonly focus?: string;
  /** The id of the machine that holds the input. */
  readonly owner?: string;
}

/** What the host did with one input, with its state before and after. */
export interface TraceEvent {
  /** The input, as `key <chord>`, `click <node>` or `pointer <event> <node>`. */
  readonly input: string;
  /** The editor scope that was active. */
  readonly scope?: string;
  /** The part of the dispatch that took the input, or `nothing`. */
  readonly takenBy: string;
  readonly command?: string;
  readonly ran: boolean;
  readonly refusal?: string;
  readonly step?: MachineStep;
  /** The facts the host computed for a pointer event. */
  readonly facts?: ReadonlyMap<Term, unknown>;
  readonly before: TraceState;
  readonly after: TraceState;
  /** The paths of the state whose watchers the host notified during the input. */
  readonly notified: readonly string[];
}

/** Spells a value so that two values of one term are equal exactly when their spellings are. */
export function canonical(term: Term, value: unknown): string {
  const ordered = term.type.t === "set" && term.type.ordered;
  const spell = (part: unknown, sorted: boolean): string => {
    if (part === undefined || part === null) {
      return "unset";
    }
    if (part instanceof Set || Array.isArray(part)) {
      const members = [...part].map((member) => spell(member, true));
      return `{${(sorted ? members.sort() : members).join(",")}}`;
    }
    if (typeof part === "object") {
      const fields = Object.entries(part)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, field]) => `${name}:${spell(field, true)}`);
      return `(${fields.join(",")})`;
    }
    return JSON.stringify(part);
  };
  return spell(value, !ordered);
}

/** The paths of the terms whose values differ between two states. */
export function changedPaths(before: TraceState, after: TraceState): string[] {
  const out: string[] = [];
  for (const [term, value] of after.values) {
    if (canonical(term, value) !== canonical(term, before.values.get(term))) {
      out.push(term.path);
    }
  }
  return out;
}

interface Tally {
  checked: number;
  readonly faults: string[];
  readonly doubts: string[];
}

function summarize(rule: string, subject: string, tally: Tally, what: string): Finding[] {
  const out: Finding[] = [];
  for (const message of tally.faults) {
    out.push({ rule, status: "violated", tier: "trace", subject, message });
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
      message: `${what} in each of ${tally.checked} recorded input(s)`,
    });
  }
  return out;
}

const tally = (): Tally => ({ checked: 0, faults: [], doubts: [] });

/**
 * Checks a recorded trace against what the model declares. These checks are not house rules:
 * each asks whether the running app did what its own registration said it would.
 */
export function traceFindings(
  model: Model,
  invariants: readonly { readonly id: string; readonly pred: Pred }[],
  trace: readonly TraceEvent[]
): Finding[] {
  const keys = tally();
  const declared = tally();
  const writes = tally();
  const reads = tally();
  const watched = tally();
  const machines = tally();
  const held = new Map(invariants.map((invariant) => [invariant.id, tally()]));
  const machineState = new Map<string, string>();
  const leftIdleAt = new Map<string, TraceState>();

  trace.forEach((event, i) => {
    const at = `input ${i} (${event.input})`;
    const changed = changedPaths(event.before, event.after);

    // the model's own answer to who takes a key has to match what the host did
    if (event.input.startsWith("key ") && event.scope !== undefined) {
      keys.checked++;
      const chord = normalizeChord(event.input.slice(4));
      const hit = resolveKey(model, event.scope, chord, (term) => event.before.values.get(term));
      const expected =
        event.before.focus !== undefined
          ? `field ${event.before.focus}`
          : event.before.owner !== undefined
            ? `machine ${event.before.owner}`
            : hit === undefined
              ? "nothing"
              : `keymap ${hit.keymap}`;
      if (expected !== event.takenBy) {
        keys.faults.push(`${at}: the model says ${expected} takes it, and ${event.takenBy} did`);
      }
    }

    declared.checked++;
    const previous = trace[i - 1];
    if (previous !== undefined) {
      const drift = changedPaths(previous.after, event.before);
      if (drift.length > 0) {
        declared.faults.push(`before ${at}: ${drift.join(", ")} changed outside any input`);
      }
    }
    if (changed.length > 0 && event.takenBy === "nothing") {
      declared.faults.push(`${at}: ${changed.join(", ")} changed though nothing declared took it`);
    } else if (changed.length > 0 && event.takenBy.startsWith("raw ")) {
      declared.doubts.push(`${at}: ${changed.join(", ")} changed in code the model cannot read`);
    }

    const command = event.command === undefined ? undefined : model.commands.get(event.command);
    if (command?.writes !== undefined) {
      writes.checked++;
      // a derived state moves with the state it is defined over, so it is never a stray write
      const allowed = new Set([
        ...command.writes.map((term) => term.path),
        ...model.definitions.map((definition) => definition.term.path),
      ]);
      const stray = changed.filter((path) => !allowed.has(path));
      if (stray.length > 0) {
        writes.faults.push(
          `${at}: ${command.id} changed ${stray.join(", ")}, which it does not declare`
        );
      }
    }

    // an opaque check that flips while none of its declared reads moved has an undeclared read
    const opaques = [...model.commands.values()].filter((entry) => entry.opaque);
    reads.checked += opaques.length > 0 ? 1 : 0;
    for (const opaque of opaques) {
      const flipped = event.before.enabled.get(opaque.id) !== event.after.enabled.get(opaque.id);
      const moved = opaque.reads.some((term) => changed.includes(term.path));
      if (flipped && !moved) {
        reads.faults.push(
          `${at}: ${opaque.id} changed its answer though none of its declared reads changed`
        );
      }
    }

    for (const binding of model.bindings.values()) {
      if (binding.watched && changed.includes(binding.term.path)) {
        watched.checked++;
        if (!event.notified.includes(binding.term.path)) {
          watched.faults.push(`${at}: ${binding.term.path} changed and its watchers were not told`);
        }
      }
    }

    if (event.step !== undefined) {
      machines.checked++;
      const def = model.machines.get(event.step.machine);
      if (def === undefined) {
        machines.faults.push(`${at}: the machine ${event.step.machine} is not declared`);
      } else {
        const env = (term: Term) =>
          event.facts?.has(term) ? event.facts.get(term) : event.before.values.get(term);
        const fault = stepFault(def, machineState.get(def.id) ?? def.initial, event.step, env);
        if (fault !== undefined) {
          machines.faults.push(`${at}: ${def.id} ${fault}`);
        }
        machineState.set(def.id, event.step.to);

        // a row marked as restoring has to leave state as it was when the machine left idle
        if (event.step.from === def.initial && event.step.to !== def.initial) {
          leftIdleAt.set(def.id, event.before);
        }
        const origin = leftIdleAt.get(def.id);
        if (def.transitions[event.step.row]?.restores === true && origin !== undefined) {
          const unrestored = changedPaths(origin, event.after);
          if (unrestored.length > 0) {
            machines.faults.push(
              `${at}: ${def.id} cancelled without restoring ${unrestored.join(", ")}`
            );
          }
        }
        if (event.step.to === def.initial) {
          leftIdleAt.delete(def.id);
        }
      }
    }

    for (const invariant of invariants) {
      const entry = held.get(invariant.id)!;
      entry.checked++;
      if (!evalPred(invariant.pred, (term) => event.after.values.get(term))) {
        entry.faults.push(`after ${at}: ${predText(invariant.pred)} does not hold`);
      }
    }
  });

  return [
    ...summarize("conformance.keys", "key dispatch", keys, "the declared key order decided"),
    ...summarize("conformance.declared-change", "state", declared, "no state changed undeclared"),
    ...summarize(
      "conformance.writes",
      "commands",
      writes,
      "commands changed only what they declare"
    ),
    ...summarize(
      "conformance.opaque-reads",
      "commands",
      reads,
      "opaque checks followed their reads"
    ),
    ...summarize("conformance.watched", "state", watched, "watchers were told"),
    ...summarize("conformance.machines", "machines", machines, "a declared row fired"),
    ...invariants.flatMap((invariant) =>
      summarize(invariant.id, predText(invariant.pred), held.get(invariant.id)!, "held")
    ),
  ];
}
