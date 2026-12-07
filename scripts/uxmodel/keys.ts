import { type Model } from "./model";
import { always, and, evalPred, or, termsOf, type Env, type Pred } from "./predicate";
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
  /** The command the binding runs. Absent means the handler acts on the key in its own code. */
  readonly command?: string;
  /** The condition of the binding's keymap. */
  readonly when: Pred;
  /** The editor whose chain lent the binding, when the other-editors fallback reached it. */
  readonly borrowedFrom?: string;
  /** True for a key the editor's own key handler takes, after every keymap. */
  readonly handler?: boolean;
  /** True for a binding that takes the key and runs nothing (`KeyBinding.inert`). */
  readonly inert?: true;
}

/** Names what a binding does: its command, nothing, or code of its own. */
export function actionText(candidate: Pick<KeyCandidate, "command" | "inert">): string {
  return candidate.command ?? (candidate.inert ? "nothing" : "code of its own");
}

export interface KeyStage {
  readonly keymap: string;
  readonly borrowedFrom?: string;
  readonly handler?: boolean;
}

/**
 * Lists the keymaps the global key handler tries for a scope, first to last: the editor's own
 * chain, the screen keymap, every other editor's chain when that fallback is on, and last the
 * keys the editor's own key handler takes. A matching binding takes the key even when its
 * command refuses, so a later stage sees only the keys every earlier stage declined. A keymap
 * is listed once, at its first place.
 */
export function keyOrder(model: Model, scope: string): KeyStage[] {
  const chain = model.chains.get(scope);
  const order: KeyStage[] = (chain?.keymaps ?? []).map((keymap) => ({ keymap }));

  if (model.keyFallbacks.screenKeymap !== undefined) {
    order.push({ keymap: model.keyFallbacks.screenKeymap });
  }
  if (model.keyFallbacks.otherEditors) {
    for (const other of model.chains.values()) {
      if (other.scope !== scope) {
        order.push(...other.keymaps.map((keymap) => ({ keymap, borrowedFrom: other.scope })));
      }
    }
  }
  if (chain?.handler !== undefined) {
    order.push({ keymap: chain.handler, handler: true });
  }
  // a keymap's later place sees only keys its first place declined, so it never takes one
  return order.filter((stage, i) => order.findIndex((s) => s.keymap === stage.keymap) === i);
}

/** Lists every binding reachable from a scope in dispatch order, or only those for one chord. */
export function keyCandidates(model: Model, scope: string, chord?: string): KeyCandidate[] {
  const wanted = chord === undefined ? undefined : normalizeChord(chord);
  const out: KeyCandidate[] = [];
  for (const { keymap, borrowedFrom, handler } of keyOrder(model, scope)) {
    const def = model.keymaps.get(keymap);
    for (const binding of def?.bindings ?? []) {
      const bound = normalizeChord(binding.chord);
      if (wanted === undefined || bound === wanted) {
        out.push({
          chord: bound,
          keymap,
          command: binding.command,
          when:
            binding.when === undefined
              ? (def?.when ?? always)
              : and(def?.when ?? always, binding.when),
          ...(borrowedFrom === undefined ? {} : { borrowedFrom }),
          ...(handler === true ? { handler } : {}),
          ...(binding.inert ? { inert: true as const } : {}),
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
  // another instance of an instanced editor is one of the other editors, and is offered the key
  // before any borrowed binding and the own handler; it decides differently from this instance
  // only where a keymap of the own chain that binds the chord reads instance state
  const instanced =
    model.keyFallbacks.otherEditors && model.ancestry(scope).some((at) => at.instanced === true);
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
    const own = earlier.filter((other) => other.borrowedFrom === undefined && !other.handler);
    if (
      instanced &&
      (candidate.borrowedFrom !== undefined || candidate.handler === true) &&
      own.some((other) => termsOf(other.when).some((term) => term.instanceOf !== undefined))
    ) {
      return {
        candidate,
        verdict : "unknown",
        hiddenBy: earlier,
        reason: `another instance of ${scope} is offered the key before it, and which binding of that instance takes the key needs two instances at once`,
      };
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
  for (const { keymap, borrowedFrom, handler } of keyOrder(model, scope)) {
    parts.push(
      borrowedFrom !== undefined
        ? `${keymap} (from ${borrowedFrom})`
        : handler === true
          ? `${keymap} (own handler)`
          : keymap
    );
  }
  return parts.join(" > ");
}
