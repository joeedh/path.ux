import { type Finding } from "./check";
import { exclusiveGestureId } from "./check_frame";
import { type Model } from "./model";
import { type TraceEvent } from "./trace";
import { copyOf, noRowMatched, surfacesOf } from "./trace_rules";
import { compareStates } from "./trace_values";

/**
 * Tests the assumption `exclusive-gesture:<machine>` for each machine: between the input that
 * takes a copy of the machine away from its start state and the input that returns it, no input
 * taken by anything else changes declared state or moves another copy of the machine. Each copy
 * is walked apart, by the named rows of its own inputs; an input a copy held with no row matching
 * leaves it where it was. An input the machine took that ran something with no row named, or a
 * step that does not say which copy took it, leaves where the copies are unknown, so the machine
 * is followed no further.
 */
export function exclusiveGestures(model: Model, trace: readonly TraceEvent[]): Finding[] {
  const walks = new Map(
    [...model.machines.values()].map((def) => [
      def.id,
      {
        def,
        // the state of each copy that has moved, keyed as `copyOf` keys it
        copies  : new Map<string, string>(),
        lost    : false,
        gestures: 0,
        tally   : { checked: 0, faults: [] as string[], doubts: [] as string[] },
      },
    ])
  );
  const declared = [...model.terms.values()].filter((term) => !term.fact);
  // a copy is named by its surface only where the machine has more than one
  const copyText = (machine: string, copy: string) =>
    surfacesOf(model, machine).length > 1
      ? `${machine} on ${copy.slice(machine.length + 1)}`
      : machine;

  trace.forEach((event, i) => {
    const at = `input ${i} (${event.input})`;
    const command = event.command === undefined ? undefined : model.commands.get(event.command);
    const step = event.step;
    const taker =
      step?.machine ??
      (event.takenBy.startsWith("machine ") ? event.takenBy.slice("machine ".length) : undefined);
    const stepCopy = step === undefined ? undefined : copyOf(model, step.machine, step.surface);
    // the copy that took the input: the one its step names, or else the machine's only copy away
    // from its start state. Undefined when that cannot be told
    const takerCopy = (() => {
      const walk = taker === undefined ? undefined : walks.get(taker);
      if (step !== undefined || walk === undefined) {
        return stepCopy;
      }
      const away = [...walk.copies].filter(([, state]) => state !== walk.def.initial);
      return away.length === 1 ? away[0][0] : copyOf(model, walk.def.id);
    })();

    for (const walk of walks.values()) {
      const { def } = walk;
      if (walk.lost) {
        continue;
      }
      for (const [copy, state] of walk.copies) {
        if (state === def.initial || copy === takerCopy) {
          continue;
        }
        const { changed, missing } = compareStates(event.before, event.after);
        const unseen = declared
          .filter((term) => !event.before.values.has(term) && !event.after.values.has(term))
          .map((term) => term.path);
        // a command that ran breaks the assumption by what it may write, whether or not it did
        const writes = command?.writes;
        const wrote =
          !event.ran || event.command === undefined
            ? undefined
            : writes === undefined
              ? `it ran ${event.command}, which declares no writes`
              : writes.length > 0
                ? `it ran ${event.command}, which writes ${writes.map((term) => term.path).join(", ")}`
                : undefined;
        const moved =
          step !== undefined && step.machine === def.id && stepCopy !== undefined
            ? `${copyText(def.id, stepCopy)} went from ${step.from} to ${step.to}`
            : undefined;
        const during = `${event.takenBy} took it while ${copyText(def.id, copy)} was in ${state}`;
        // the input may have been this copy's own, when the machine took it and its copy is unknown
        const maybeOwn = taker === def.id && takerCopy === undefined;
        const what = [
          ...(wrote === undefined ? [] : [wrote]),
          ...(changed.length === 0 ? [] : [`${changed.join(", ")} changed`]),
          ...(moved === undefined ? [] : [moved]),
        ];
        if (what.length > 0 && maybeOwn) {
          walk.tally.doubts.push(
            `${at}: ${def.id} took it while ${copyText(def.id, copy)} was in ${state}, and which copy took it is not known; ${what.join(", and ")}`
          );
        } else if (what.length > 0) {
          walk.tally.faults.push(`${at}: ${during}; ${what.join(", and ")}`);
        } else if (missing.length + unseen.length > 0) {
          const paths = [...missing, ...unseen];
          walk.tally.doubts.push(
            `${at}: ${during}; ${paths.join(", ")} ${paths.length === 1 ? "was" : "were"} not recorded on both sides, so a change could not be ruled out`
          );
        } else {
          walk.tally.checked++;
        }
      }
    }

    const walk = taker === undefined ? undefined : walks.get(taker);
    if (walk === undefined || walk.lost || noRowMatched(event)) {
      return;
    }
    if (step === undefined || stepCopy === undefined) {
      walk.lost = true;
      // what broke the assumption before stands, and nothing after it is tested
      if (walk.tally.faults.length === 0) {
        walk.tally.doubts.push(
          step === undefined
            ? `${at}: ${walk.def.id} took it and the trace names no row, so where ${walk.def.id} was after it is not known and no later input was tested`
            : `${at}: ${walk.def.id} has more than one copy and the step does not say which took it, so where its copies were is not known and no later input was tested`
        );
      }
      return;
    }
    const from = walk.copies.get(stepCopy) ?? walk.def.initial;
    if (from === walk.def.initial && step.to !== walk.def.initial) {
      walk.gestures++;
    }
    walk.copies.set(stepCopy, step.to);
  });

  return [...walks.values()].flatMap(({ def, gestures, tally: { checked, faults, doubts } }) => {
    const base = { rule: exclusiveGestureId(def.id), tier: "trace", subject: def.id } as const;
    const out: Finding[] = [
      ...faults.map((message): Finding => ({ ...base, status: "violated", message })),
      ...doubts.map((message): Finding => ({ ...base, status: "unverified", message })),
    ];
    if (out.length > 0 || gestures === 0) {
      return out;
    }
    return [
      {
        ...base,
        status : "observed",
        message:
          checked === 0
            ? `${gestures} recorded gesture(s), and no input taken by anything else came during them`
            : `${gestures} recorded gesture(s), and none of the ${checked} input(s) taken by anything else during them changed declared state`,
      },
    ];
  });
}
