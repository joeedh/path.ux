import {
  kind,
  optional,
  orderedSet,
  ref,
  setOf,
  type Kind,
  type StateType,
} from "../uxmodel/types";
import { type KindDecl, type TermDecl } from "./types";

/** Collects every name a hand declaration gets wrong, and fails once with all of them. */
export class DeclarationCheck {
  readonly errors: string[] = [];

  fail(message: string) {
    this.errors.push(message);
  }

  /** Throws one error that lists every name the app does not have, if there is any. */
  throwIfAny() {
    if (this.errors.length > 0) {
      const list = this.errors.map((error) => `\n- ${error}`).join("");
      throw new Error(`the hand-written declarations name things the app does not have:${list}`);
    }
  }
}

/** Builds the declared kinds, each after its parent. A parent nobody declares is an error. */
export function buildKinds(decls: readonly KindDecl[], check: DeclarationCheck): Map<string, Kind> {
  const kinds = new Map<string, Kind>();
  const pending = [...decls];
  while (pending.length > 0) {
    const i = pending.findIndex((decl) => decl.parent === undefined || kinds.has(decl.parent));
    if (i < 0) {
      for (const decl of pending) {
        check.fail(
          `the kind ${decl.name} names the parent ${String(decl.parent)}, which no kind declares`
        );
      }
      break;
    }
    const [decl] = pending.splice(i, 1);
    if (kinds.has(decl.name)) {
      check.fail(`the kind ${decl.name} is declared twice`);
    }
    kinds.set(
      decl.name,
      kind(decl.name, decl.parent === undefined ? undefined : kinds.get(decl.parent))
    );
  }
  return kinds;
}

/** The kind of the members of each list a kind declaration names, by the list's path. */
export function listKinds(
  decls: readonly KindDecl[],
  kinds: ReadonlyMap<string, Kind>
): Map<string, Kind> {
  const out = new Map<string, Kind>();
  for (const decl of decls) {
    const k = kinds.get(decl.name);
    for (const list of decl.lists ?? []) {
      if (k !== undefined) {
        out.set(list, k);
      }
    }
  }
  return out;
}

/** The state type a term declaration gives, or undefined when it names no declared kind. */
export function declaredType(
  decl: TermDecl,
  kinds: ReadonlyMap<string, Kind>
): StateType | undefined {
  const k = decl.kind === undefined ? undefined : kinds.get(decl.kind);
  if (k === undefined) {
    return undefined;
  }
  switch (decl.shape) {
    case "ref":
      return ref(k);
    case "optional":
      return optional(ref(k));
    case "set":
      return setOf(ref(k));
    case "ordered-set":
      return orderedSet(ref(k));
    case undefined:
      return undefined;
  }
}
