import { type Model } from "./model";
import { always, evalPred, or, type Env, type Pred } from "./predicate";
import { implies, satisfiable } from "./solve";

/** Puts a key chord into one spelling, so that `Ctrl+a` and `ctrl+A` compare equal. */
export function normalizeChord(chord: string): string {
  const parts = chord.split("+").map((part) => part.trim());
  const key = parts.pop() ?? "";
  const mods = parts.map((mod) => mod.toLowerCase()).sort();
  return [...mods, key.length === 1 ? key.toUpperCase() : key].join("+");
}

/** One binding the global key handler may reach from a scope, in the order it is tried. */
export interface KeyCandidate {
  readonly chord: string;
  readonly keymap: string;
  readonly command: string;
  /** The condition of the binding's keymap. */
  readonly when: Pred;
  /** The editor whose chain lent the binding, when the other-editors fallback reached it. */
  readonly borrowedFrom?: string;
}

/**
 * Lists the keymaps the global key handler tries for a scope, first to last: the editor's own
 * chain, the screen keymap, then every other editor's chain when that fallback is on.
 */
export function keyOrder(model: Model, scope: string): { keymap: string; borrowedFrom?: string }[] {
  const order: { keymap: string; borrowedFrom?: string }[] = (
    model.chains.get(scope)?.keymaps ?? []
  ).map((keymap) => ({ keymap }));

  if (model.keyFallbacks.screenKeymap !== undefined) {
    order.push({ keymap: model.keyFallbacks.screenKeymap });
  }
  if (model.keyFallbacks.otherEditors) {
    for (const chain of model.chains.values()) {
      if (chain.scope !== scope) {
        order.push(...chain.keymaps.map((keymap) => ({ keymap, borrowedFrom: chain.scope })));
      }
    }
  }
  return order;
}

/** Lists every binding reachable from a scope in dispatch order, or only those for one chord. */
export function keyCandidates(model: Model, scope: string, chord?: string): KeyCandidate[] {
  const wanted = chord === undefined ? undefined : normalizeChord(chord);
  const out: KeyCandidate[] = [];
  for (const { keymap, borrowedFrom } of keyOrder(model, scope)) {
    const def = model.keymaps.get(keymap);
    for (const binding of def?.bindings ?? []) {
      const bound = normalizeChord(binding.chord);
      if (wanted === undefined || bound === wanted) {
        out.push({
          chord: bound,
          keymap,
          command: binding.command,
          when   : def?.when ?? always,
          borrowedFrom,
        });
      }
    }
  }
  return out;
}

/** Answers which binding a key press in a scope runs in one state, from the model alone. */
export function resolveKey(
  model: Model,
  scope: string,
  chord: string,
  env: Env
): KeyCandidate | undefined {
  return keyCandidates(model, scope, chord).find((candidate) => evalPred(candidate.when, env));
}

export interface BindingVerdict {
  readonly candidate: KeyCandidate;
  /** `live` can run in some state. `dead` never can. `unknown` could not be decided. */
  readonly verdict: "live" | "dead" | "unknown";
  /** The earlier bindings that between them always take the key, for a dead binding. */
  readonly hiddenBy: readonly KeyCandidate[];
  readonly reason?: string;
}

/**
 * Judges every binding reachable from a scope. A binding is live when some state allowed by the
 * assumptions has its keymap applying and no earlier keymap that binds the same chord applying.
 * A binding whose keymap can never apply is dead with an empty `hiddenBy`.
 */
export function judgeBindings(
  model: Model,
  scope: string,
  assume: readonly Pred[]
): BindingVerdict[] {
  const all = keyCandidates(model, scope);
  return all.map((candidate, i) => {
    const earlier = all.slice(0, i).filter((other) => other.chord === candidate.chord);
    const result = implies(candidate.when, or(...earlier.map((other) => other.when)), assume);
    if (result.status === "holds") {
      const applies = earlier.length > 0 && satisfiable(candidate.when, assume).status !== "no";
      return { candidate, verdict: "dead", hiddenBy: applies ? earlier : [] };
    }
    if (result.status === "unknown") {
      return { candidate, verdict: "unknown", hiddenBy: earlier, reason: result.reason };
    }
    return { candidate, verdict: "live", hiddenBy: [] };
  });
}

/**
 * Spells out who gets a key pressed in a scope, first to last. The first two entries are not
 * keymaps: a focused text input and a gesture in progress each take every key.
 */
export function keyOrderText(model: Model, scope: string): string {
  const parts = ["focused text input", "gesture in progress"];
  for (const { keymap, borrowedFrom } of keyOrder(model, scope)) {
    parts.push(borrowedFrom === undefined ? keymap : `${keymap} (from ${borrowedFrom})`);
  }
  return parts.join(" > ");
}
