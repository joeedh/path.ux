import type { Model, Waiver } from "./model";

// What an app has that its authored model never mentions. The conformance rules judge what the
// model declares against what the app shows; this is the other direction

/** The sorts of thing an author can state, and so can leave out. */
export type UndeclaredKind = "command" | "term" | "control" | "key";

/** One thing the app has and the model lacks. */
export interface Undeclared {
  readonly kind: UndeclaredKind;
  /** The command id, term path, node id, or `keymap: chord`. */
  readonly id: string;
}

/** The rule id a waiver names to excuse one of these, with the subject `<kind>:<id>`. */
export const UNDECLARED_RULE = "undeclared";

/** Each command, term, control and key chord of `have` that `lacks` does not hold, in a stable order. */
function missingFrom(have: Model, lacks: Model, excused: ReadonlySet<string>): Undeclared[] {
  const found: Undeclared[] = [];
  const add = (kind: UndeclaredKind, id: string) => {
    if (!excused.has(`${kind}:${id}`)) {
      found.push({ kind, id });
    }
  };
  for (const id of have.commands.keys()) {
    if (!lacks.commands.has(id)) add("command", id);
  }
  for (const path of have.terms.keys()) {
    if (!lacks.terms.has(path)) add("term", path);
  }
  for (const id of have.nodes.keys()) {
    if (!lacks.nodes.has(id)) add("control", id);
  }
  const chords = (model: Model) =>
    new Set(
      [...model.keymaps.values()].flatMap((k) => k.bindings.map((b) => `${k.id}: ${b.chord}`))
    );
  const held = chords(lacks);
  for (const chord of chords(have)) {
    if (!held.has(chord)) add("key", chord);
  }
  return found.sort((a, b) =>
    a.kind === b.kind ? a.id.localeCompare(b.id) : a.kind.localeCompare(b.kind)
  );
}

const excusedBy = (waivers: readonly Waiver[], rule: string) =>
  new Set(waivers.filter((w) => w.rule === rule).map((w) => w.subject));

/**
 * Lists what `read`, the model read from the running app, holds that `authored` lacks. It
 * compares only what an author states: commands, terms, controls and key chords, and not the
 * adapter's own detail. A waiver naming `undeclared` and `<kind>:<id>` excuses one.
 */
export function undeclaredIn(
  authored: Model,
  read: Model,
  waivers: readonly Waiver[] = []
): Undeclared[] {
  return missingFrom(read, authored, excusedBy(waivers, UNDECLARED_RULE));
}

/** The rule id a waiver names to excuse one of these, with the subject `<kind>:<id>`. */
export const UNBUILT_RULE = "unbuilt";

/**
 * Lists what `authored` declares that `read` lacks: the part of the design the app has not built
 * yet, or has dropped. A waiver naming `unbuilt` and `<kind>:<id>` excuses one.
 */
export function unbuiltIn(
  authored: Model,
  read: Model,
  waivers: readonly Waiver[] = []
): Undeclared[] {
  return missingFrom(authored, read, excusedBy(waivers, UNBUILT_RULE));
}

/** A count by kind, then each one on a line, so a young app's flood reads as a summary first. */
export function undeclaredText(
  found: readonly Undeclared[],
  list = true,
  word = "undeclared"
): string {
  const counts = new Map<UndeclaredKind, number>();
  for (const { kind } of found) {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const summary = [...counts].map(([kind, n]) => `${n} ${kind}${n === 1 ? "" : "s"}`).join(", ");
  const head = found.length === 0 ? `nothing ${word}` : `${word}: ${summary}`;
  return [head, ...(list ? found.map((u) => `  ${u.kind} ${u.id}`) : [])].join("\n");
}
