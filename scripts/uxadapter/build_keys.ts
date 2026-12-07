import { normalizeChord } from "../uxmodel/keys";
import { type KeyBinding, type Model } from "../uxmodel/model";
import { evalPred, predText, termsOf, type Env, type Pred } from "../uxmodel/predicate";
import { type DeclarationCheck } from "./declare";
import { mergeOrder } from "./merge";
import { screenBindings } from "./build_screen_keys";
import { addRoute, record, type SideTables } from "./side";
import { type Declarations, type KeymapRead, type StateRead, type TermRead } from "./types";

/** The scope the screen keymap's routes are given. */
export const SCREEN = "screen";

/**
 * Reads a state's recorded values as the model holds them: an enum by its name rather than the
 * number the app keeps.
 */
export function stateEnv(state: StateRead, terms: ReadonlyMap<string, TermRead>): Env {
  return (term) => {
    const raw = state.values[term.path];
    const names = terms.get(term.path)?.enumValues;
    if (names !== undefined && typeof raw === "number") {
      return Object.keys(names).find((name) => names[name] === raw);
    }
    return raw;
  };
}

function addHotkeyRoutes(
  keymap: KeymapRead | undefined,
  scopeId: string,
  model: Model,
  side: SideTables
) {
  for (const binding of keymap?.bindings ?? []) {
    if (binding.command !== undefined) {
      addRoute(
        model,
        side,
        {
          command: binding.command,
          via    : "hotkey",
          scope  : scopeId,
          chord  : binding.chord,
          keymap : keymap!.id,
        },
        { from: "keymap", where: keymap!.id }
      );
    }
  }
}

/**
 * Checks each keymap condition against what the app did: in every state, a scope that returns
 * the keymap somewhere must return it exactly when the condition holds on that state's values.
 */
function checkConditions(
  read: { states: readonly StateRead[]; terms: readonly TermRead[] },
  conditions: Readonly<Record<string, Pred>>,
  check: DeclarationCheck
) {
  const termReads = new Map(read.terms.map((term) => [term.path, term]));
  for (const [id, pred] of Object.entries(conditions)) {
    const scopes = new Set(
      read.states.flatMap((s) => s.areas.filter((a) => a.keymaps.includes(id)).map((a) => a.scope))
    );
    for (const s of read.states) {
      const missing = termsOf(pred).filter((term) => !(term.path in s.values));
      if (missing.length > 0) {
        check.fail(
          `the condition of the keymap ${id} reads ${missing.map((t) => t.path).join(", ")}, which ${s.name} did not record`
        );
        continue;
      }
      const holds = evalPred(pred, stateEnv(s, termReads));
      for (const area of s.areas.filter((a) => scopes.has(a.scope))) {
        const returned = area.keymaps.includes(id);
        if (returned !== holds) {
          check.fail(
            `the keymap ${id} has the condition ${predText(pred)}, which is ${holds} in ${s.name}, and ${area.scope} ${returned ? "returned" : "did not return"} it`
          );
        }
      }
    }
  }
}

/**
 * The chords `inertKeys` declares, by keymap. Each has to be a hotkey of that keymap that names
 * no command, or the declaration fails.
 */
function inertChords(
  decl: Declarations,
  keymaps: ReadonlyMap<string, KeymapRead>,
  check: DeclarationCheck
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const { keymap, chords } of decl.inertKeys ?? []) {
    const read = keymaps.get(keymap);
    for (const chord of chords.map(normalizeChord)) {
      const bound = read?.bindings.filter((b) => normalizeChord(b.chord) === chord) ?? [];
      if (!bound.some((b) => b.command === undefined)) {
        check.fail(
          `the key ${chord} is declared inert in ${keymap}, which has no hotkey for it that runs nothing`
        );
      }
      (out.get(keymap) ?? out.set(keymap, new Set()).get(keymap)!).add(chord);
    }
  }
  return out;
}

/**
 * Adds every keymap the states saw, each scope's chain in the order its editor returns them, and
 * a hotkey route per binding. A keymap a scope returns in only some states needs a condition.
 */
export function addKeys(
  read: {
    states: readonly StateRead[];
    terms: readonly TermRead[];
    screenKeymap?: string;
  },
  decl: Declarations,
  check: DeclarationCheck,
  conditions: Readonly<Record<string, Pred>>,
  model: Model,
  side: SideTables
) {
  const keymaps = new Map<string, KeymapRead>();
  // a screen keymap the app rebuilds is read across the states as one
  const screen = screenBindings(read, decl, check, conditions, side.issues);
  if (screen !== undefined) {
    keymaps.set(screen.id, screen);
  }
  for (const s of read.states) {
    side.issues.push(...s.issues);
    for (const keymap of s.keymaps) {
      const known = keymaps.get(keymap.id);
      if (known === undefined) {
        keymaps.set(keymap.id, keymap);
      } else if (
        keymap.id !== screen?.id &&
        JSON.stringify(known.bindings) !== JSON.stringify(keymap.bindings)
      ) {
        side.issues.push(`two keymaps share the id ${keymap.id} and bind different keys`);
      }
    }
  }
  checkConditions(read, conditions, check);
  const inert = inertChords(decl, keymaps, check);
  for (const keymap of keymaps.values()) {
    const bindings = keymap.id === screen?.id ? screen.bindings : keymap.bindings;
    model.addKeymap({
      id: keymap.id,
      ...(conditions[keymap.id] === undefined ? {} : { when: conditions[keymap.id] }),
      bindings: bindings.map((b): KeyBinding =>
        b.command === undefined && inert.get(keymap.id)?.has(normalizeChord(b.chord))
          ? { ...b, inert: true }
          : { ...b }
      ),
    });
    record(side, `keymap:${keymap.id}`, "keymap", keymap.id);
    for (const binding of bindings) {
      if (
        binding.command === undefined &&
        !inert.get(keymap.id)?.has(normalizeChord(binding.chord))
      ) {
        side.issues.push(
          `the hotkey ${binding.chord} in ${keymap.id} runs a callback and names no command`
        );
      }
    }
  }

  const scopes = new Map<string, { lists: string[][]; states: Set<string>; onKeydown: boolean }>();
  for (const s of read.states) {
    for (const area of s.areas) {
      const byState = (side.chainsByState[area.scope] ??= {});
      const seenChain = byState[s.name];
      if (seenChain === undefined) {
        byState[s.name] = [...area.keymaps];
      } else if (seenChain.join() !== area.keymaps.join()) {
        side.issues.push(`in ${s.name}, two ${area.scope} editors return different keymaps`);
      }
      const entry = scopes.get(area.scope) ?? { lists: [], states: new Set(), onKeydown: false };
      entry.lists.push([...area.keymaps]);
      entry.states.add(s.name);
      entry.onKeydown ||= area.onKeydown;
      scopes.set(area.scope, entry);
      for (const id of area.keymaps) {
        const seen = ((side.keymapPresence[id] ??= {})[area.scope] ??= []);
        if (!seen.includes(s.name)) {
          seen.push(s.name);
        }
      }
    }
  }

  const handlers = new Map((decl.handlers ?? []).map((h) => [h.scope, h]));
  for (const h of handlers.values()) {
    if (!scopes.get(h.scope)?.onKeydown) {
      check.fail(
        `keys are declared for the on_keydown of ${h.scope}, which no editor of that scope has`
      );
    }
  }

  for (const [scopeId, entry] of scopes) {
    const chain = mergeOrder(entry.lists);
    const hand = handlers.get(scopeId);
    let handler: string | undefined;
    if (hand !== undefined) {
      handler = `${scopeId}.on_keydown`;
      model.addKeymap({
        id      : handler,
        bindings: hand.keys.map((key) => ({ chord: normalizeChord(key) })),
      });
      record(side, `keymap:${handler}`, "declared", hand.note);
    } else if (entry.onKeydown) {
      side.issues.push(`the editor ${scopeId} has an on_keydown whose keys nobody declared`);
    }
    if (chain.length === 0 && handler === undefined) {
      continue;
    }
    model.setChain({
      scope  : scopeId,
      keymaps: chain,
      ...(handler === undefined ? {} : { handler }),
    });
    record(side, `chain:${scopeId}`, "area", "getKeyMaps()");
    for (const id of chain) {
      const states = side.keymapPresence[id]?.[scopeId] ?? [];
      // with no condition the model would hold the keymap live in every state
      if (states.length < entry.states.size && conditions[id] === undefined) {
        check.fail(
          `${scopeId} returns the keymap ${id} only in ${states.join(", ")}, and no condition says when`
        );
      }
      addHotkeyRoutes(keymaps.get(id), scopeId, model, side);
    }
  }
  if (read.screenKeymap !== undefined) {
    addHotkeyRoutes(keymaps.get(read.screenKeymap), SCREEN, model, side);
  }
}
