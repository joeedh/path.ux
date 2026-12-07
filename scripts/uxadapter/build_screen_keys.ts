import { normalizeChord } from "../uxmodel/keys";
import { type KeyBinding } from "../uxmodel/model";
import { evalPred, type Pred } from "../uxmodel/predicate";
import { stateEnv } from "./build_keys";
import { type DeclarationCheck } from "./declare";
import { mergeOrder } from "./merge";
import { type BindingRead, type Declarations, type StateRead, type TermRead } from "./types";

const keyOf = (b: BindingRead) => `${normalizeChord(b.chord)} -> ${b.command ?? ""}`;
const chordOfKey = (key: string) => key.slice(0, key.indexOf(" -> "));
const pair = (a: string, b: string) => `${a} before ${b}`;

/**
 * Puts each chord's bindings, in the slots the merge gave them, in the one order every state
 * agrees on. Only that order decides which binding takes a key; bindings of other chords may move
 * past each other between states. Fails where two states order a pair of one chord's bindings
 * differently, or where no single order agrees with every state.
 */
function chordOrder(
  merged: readonly string[],
  states: readonly { name: string; keys: readonly string[] }[],
  check: DeclarationCheck
): string[] {
  const out = [...merged];
  for (const chord of new Set(merged.map(chordOfKey))) {
    const nodes = merged.filter((key) => chordOfKey(key) === chord);
    if (nodes.length < 2) {
      continue;
    }
    // each ordered pair, with the first state that holds it
    const before = new Map<string, string>();
    const disagree = new Set<string>();
    for (const state of states) {
      const own = state.keys.filter((key) => chordOfKey(key) === chord);
      own.forEach((a, i) =>
        own.slice(i + 1).forEach((b) => {
          const other = before.get(pair(b, a));
          if (other !== undefined) {
            disagree.add(
              `${other} and ${state.name} try the screen keymap's bindings of ${chord} in different orders, which one keymap cannot state`
            );
          }
          if (!before.has(pair(a, b))) {
            before.set(pair(a, b), state.name);
          }
        })
      );
    }
    disagree.forEach((fault) => check.fail(fault));
    const order: string[] = [];
    const left = [...nodes];
    while (left.length > 0) {
      const next = left.find((b) => !left.some((a) => a !== b && before.has(pair(a, b))));
      if (next === undefined) {
        if (disagree.size === 0) {
          check.fail(
            `no one order of the screen keymap's bindings of ${chord} agrees with every state`
          );
        }
        order.push(...left);
        break;
      }
      order.push(next);
      left.splice(left.indexOf(next), 1);
    }
    const slots = merged.flatMap((key, i) => (chordOfKey(key) === chord ? [i] : []));
    slots.forEach((slot, n) => (out[slot] = order[n]));
  }
  return out;
}

/**
 * Reads the screen keymap of every state as one keymap, when its bindings differ between states.
 * A binding it holds only in some states takes the condition of the keymap that `screenKeysWhen`
 * names for its chord, which has to hold in exactly those states. Answers undefined for a screen
 * keymap that every state reads alike.
 */
export function screenBindings(
  read: { states: readonly StateRead[]; terms: readonly TermRead[]; screenKeymap?: string },
  decl: Declarations,
  check: DeclarationCheck,
  conditions: Readonly<Record<string, Pred>>,
  issues: string[]
): { id: string; bindings: KeyBinding[] } | undefined {
  const id = read.screenKeymap;
  const declared = Object.values(decl.screenKeysWhen ?? {})
    .flat()
    .map(normalizeChord);
  const lists = read.states.map((s) => s.keymaps.find((k) => k.id === id)?.bindings ?? []);
  if (id === undefined || lists.every((l) => JSON.stringify(l) === JSON.stringify(lists[0]))) {
    if (declared.length > 0) {
      issues.push(
        `screenKeysWhen names ${declared.join(", ")}, and the screen keymap binds the same keys in every state`
      );
    }
    return undefined;
  }

  const whenOf = new Map<string, string>();
  for (const [keymap, chords] of Object.entries(decl.screenKeysWhen ?? {})) {
    for (const chord of chords.map(normalizeChord)) {
      if (whenOf.has(chord)) {
        check.fail(`screenKeysWhen gives the chord ${chord} two conditions`);
      }
      whenOf.set(chord, keymap);
    }
  }
  const termReads = new Map(read.terms.map((term) => [term.path, term]));
  const byKey = new Map(lists.flat().map((b) => [keyOf(b), b]));
  const bindings: KeyBinding[] = [];
  const merged = chordOrder(
    mergeOrder(lists.map((l) => l.map(keyOf))),
    read.states.map((s, i) => ({ name: s.name, keys: lists[i].map(keyOf) })),
    check
  );
  const conditional = new Set<string>();
  for (const key of merged) {
    const binding = byKey.get(key)!;
    const present = lists.map((l) => l.some((b) => keyOf(b) === key));
    if (present.every(Boolean)) {
      bindings.push({ ...binding });
      continue;
    }
    const chord = normalizeChord(binding.chord);
    conditional.add(chord);
    const keymap = whenOf.get(chord);
    const when = keymap === undefined ? undefined : conditions[keymap];
    const only = read.states.filter((_, i) => present[i]).map((s) => s.name);
    if (when === undefined) {
      check.fail(
        `the screen keymap binds ${chord} only in ${only.join(", ")}, and no condition says when`
      );
      continue;
    }
    read.states.forEach((s, i) => {
      if (evalPred(when, stateEnv(s, termReads)) !== present[i]) {
        check.fail(
          `the screen keymap binds ${chord} while the condition of ${keymap} holds, which in ${s.name} is ${!present[i]}, and the binding was ${present[i] ? "there" : "not there"}`
        );
      }
    });
    bindings.push({ ...binding, when });
  }
  const unused = declared.filter((chord) => !conditional.has(chord));
  if (unused.length > 0) {
    issues.push(
      `screenKeysWhen names ${unused.join(", ")}, which the screen keymap binds alike in every state, or not at all`
    );
  }
  return { id, bindings };
}
