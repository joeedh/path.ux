import { touching } from "./check_touch";
import { inputOwner, instancedScope } from "./instances";
import { normalizeChord } from "./keys";
import { type Model } from "./model";
import { evalRecorded, type Term } from "./predicate";
import { type TraceEvent } from "./trace";
import { bareModifier, takerPhrase, unknownTaker, wellTaken } from "./trace_forms";
import { recordedKey, type Tally } from "./trace_parts";

/** The key inputs whose chord is a modifier alone, which compare no dispatch. */
export interface BareKeys {
  count: number;
  first?: string;
}

/**
 * Holds the model's own answer to who takes a key to what the host did. A key whose taker the
 * trace does not know, and a modifier alone, compare nothing; the first leaves a doubt with the
 * reason, and the second is counted in `bare`.
 */
export function keyDispatch(
  model: Model,
  event: TraceEvent,
  at: string,
  keys: Tally,
  bare: BareKeys
) {
  if (!event.input.startsWith("key ") || event.scope === undefined) {
    return;
  }
  const chord = normalizeChord(event.input.slice(4));
  // a taker spelled wrongly is reported once as a problem of the trace, and compared with nothing
  if (!wellTaken(model, event)) {
    return;
  }
  if (bareModifier(model, chord)) {
    bare.count++;
    bare.first ??= at;
    return;
  }
  // the machine holding the input is the one of the input's own instance
  const held = inputOwner(model, event);
  if (held.doubt !== undefined && event.before.focus === undefined) {
    keys.doubts.push(`${at}: ${held.doubt}, so who takes the key is not known`);
    return;
  }
  // a wrong answer concerns what the model read to give it, and the key results reading that
  const scope = event.scope;
  const { result: hit, touched } = touching(model, (viewed) =>
    recordedKey(viewed, scope, chord, event.before.values)
  );
  const expected =
    event.before.focus !== undefined
      ? `field ${event.before.focus}`
      : held.owner !== undefined
        ? `machine ${held.owner}`
        : hit.unread !== undefined
          ? undefined
          : hit.keymap === undefined
            ? "nothing"
            : `keymap ${hit.keymap}`;
  // with the other-editors fallback, a key reaches other editors' keymaps, and which instance
  // of an instanced editor it reaches, this one's or another's, the model does not state
  const own = [...(model.chains.get(scope)?.keymaps ?? []), model.keyFallbacks.screenKeymap];
  const fallback = (taker: string | undefined) =>
    taker !== undefined &&
    !taker.startsWith("field ") &&
    !taker.startsWith("machine ") &&
    taker !== "nothing" &&
    !own.some((keymap) => keymap !== undefined && taker === `keymap ${keymap}`);
  const takerScopes = (taker: string | undefined) =>
    fallback(taker)
      ? [...model.chains.values()].flatMap((chain) =>
          chain.keymaps.some((keymap) => taker === `keymap ${keymap}`)
            ? [instancedScope(model, chain.scope) ?? []].flat()
            : []
        )
      : [];
  const unknown = unknownTaker(event);
  // the instanced scopes the fallback may reach; with one instance of each listed before the
  // input, the instance it reaches is certain
  const reached = new Set([
    ...(fallback(expected) ? [instancedScope(model, scope) ?? []].flat() : []),
    ...takerScopes(expected),
    ...(unknown === undefined ? takerScopes(event.takenBy) : []),
  ]);
  const listed = (scopeId: string) =>
    event.before.instances === undefined
      ? Infinity
      : event.before.instances.filter((record) => record.scope === scopeId).length;
  const otherInstance =
    model.keyFallbacks.otherEditors && [...reached].some((scopeId) => listed(scopeId) > 1);
  if (expected === undefined) {
    keys.doubts.push(
      `${at}: a keymap condition reads ${hit.unread}, which was not recorded, so the model's answer is unknown`
    );
  } else if (unknown !== undefined) {
    const runs = bindingOf(model, expected, chord, event.before.values);
    const ran =
      event.command === undefined
        ? "no command ran"
        : `${event.command} ${event.ran ? "ran" : "did not run"}`;
    keys.doubts.push(
      `${at}: the model says ${expected} takes it${runs === undefined ? "" : `, which runs ${runs}`}, and ${ran}; ${unknown}`
    );
  } else if (otherInstance && expected !== event.takenBy) {
    keys.doubts.push(
      `${at}: the model says ${expected} takes it, and ${takerPhrase(event.takenBy)} did, but the fallback to other editors offers the key to an instanced editor, and which of its instances takes it the model does not state`
    );
  } else if (hit.inert === true && expected === event.takenBy) {
    // the model and the host agree on the taker, and an inert binding runs nothing
    keys.checked++;
    if (event.command !== undefined) {
      const fault = `${at}: ${event.takenBy} took it with an inert binding, which runs nothing, and the trace names ${event.command}`;
      keys.faults.push(fault);
      keys.concerns.set(fault, [...touched]);
    }
  } else {
    keys.checked++;
    // a keymap that took the key ran its binding's command, or the trace contradicts itself
    const runs = bindingOf(model, event.takenBy, chord, event.before.values);
    const fault =
      expected !== event.takenBy
        ? `${at}: the model says ${expected} takes it, and ${takerPhrase(event.takenBy)} did`
        : runs !== undefined && event.command !== runs
          ? `${at}: ${event.takenBy} took it, whose binding runs ${runs}, and the trace ${event.command === undefined ? "names no command" : `names ${event.command}`}`
          : undefined;
    if (fault !== undefined) {
      keys.faults.push(fault);
      keys.concerns.set(fault, [...touched]);
    }
  }
}

/**
 * The command a keymap taker's binding for a chord runs, or undefined for any other taker. Of a
 * keymap's bindings for the chord, the first whose condition held before the input took it.
 */
function bindingOf(
  model: Model,
  taker: string,
  chord: string,
  values: ReadonlyMap<Term, unknown>
): string | undefined {
  if (!taker.startsWith("keymap ")) {
    return undefined;
  }
  return model.keymaps
    .get(taker.slice("keymap ".length))
    ?.bindings.find(
      (binding) =>
        normalizeChord(binding.chord) === chord &&
        (binding.when === undefined || evalRecorded(binding.when, values) === true)
    )?.command;
}

/** The doubt that sums up the keys `keyDispatch` counted as a modifier alone. */
export function bareKeysDoubt(bare: BareKeys): string[] {
  return bare.count === 0
    ? []
    : [
        `${bare.count} key input(s), the first ${bare.first}, were a modifier alone, which no keymap of the model binds, so what took them was not compared`,
      ];
}
