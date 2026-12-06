import { familyMember, nodeId, type FamilyDef, type Model, type Snapshot } from "./model";
import { and, contains, never, nonEmpty, or, type Pred, type Term } from "./predicate";
import { type Scalar } from "./types";
import { satisfiable } from "./solve";

/** A condition the model cannot put in a predicate, with the reason. */
export interface Unstated {
  readonly unstated: string;
}

/**
 * When something exists: in the states where a predicate holds, always when undefined, or in
 * states the model cannot say.
 */
export type Existence = Pred | undefined | Unstated;

export function isUnstated(existence: Existence): existence is Unstated {
  return existence !== undefined && "unstated" in existence;
}

/** Names the claim that a control exists exactly where its declared condition holds. */
export function presentId(node: string): string {
  return `present:${node}`;
}

/** Joins two conditions that must both hold. */
export function both(a: Existence, b: Existence): Existence {
  if (isUnstated(a)) {
    return a;
  }
  if (isUnstated(b)) {
    return b;
  }
  return a === undefined ? b : b === undefined ? a : and(a, b);
}

/**
 * How the host spells an element of a members' set in a member's node id, which is the one rule
 * for turning a member id into a value. A number is spelled as `String` writes it, so 1, -1 and
 * 0.5 but never 01 or 1e0. Text, an enum value included, is spelled as itself. A ref is spelled
 * by its id as `String` writes it, whether the id is a number or text. A bool is true or false.
 */
export function memberSpelling(value: unknown): string {
  return String(value);
}

/**
 * The distinct elements of a recorded set that a member id names. More than one means two
 * elements are spelled alike, and the id names neither for certain.
 */
export function spelledBy(elements: Iterable<unknown>, member: string): unknown[] {
  return [...new Set([...elements].filter((element) => memberSpelling(element) === member))];
}

// when the members' set holds the element a member's id names. A ref id may be a number or
// text, so a ref member spelled as a number is held as either
function memberHeld(family: FamilyDef, member: string): Pred | Unstated {
  const type = family.members.type;
  const element = type.t === "set" ? type.of : type;
  const unstated = {
    unstated: `${family.members.path} holds ${element.t} elements, and which one the member id ${member} names cannot be said`,
  };
  const held = (value: Scalar) => contains(family.members, value);
  const named = (value: number | boolean) =>
    memberSpelling(value) === member ? held(value) : unstated;
  switch (element.t) {
    case "ref": {
      const id = Number(member);
      return memberSpelling(id) === member ? or(held(member), held(id)) : held(member);
    }
    case "string":
    case "enum":
      return held(member);
    case "number":
      return named(Number(member));
    case "bool":
      return named(member === "true");
    default:
      return unstated;
  }
}

/**
 * When a family's member exists, judged against recorded values: the set's recorded elements
 * are matched to the member id by their spelling. Where the set was not recorded this is
 * `familyExistence`, which then reads state the evidence lacks.
 */
export function recordedFamilyExistence(
  family: FamilyDef,
  member: string,
  values: ReadonlyMap<Term, unknown>
): Existence {
  const recorded = values.get(family.members);
  if (family.members.type.t !== "set" || !values.has(family.members)) {
    return familyExistence(family, member);
  }
  const elements =
    typeof recorded === "object" && recorded !== null && Symbol.iterator in recorded
      ? [...(recorded as Iterable<unknown>)]
      : [];
  const named = spelledBy(elements, member);
  if (named.length > 1) {
    return {
      unstated: `${family.members.path} holds ${named.map((v) => JSON.stringify(v)).join(" and ")}, spelled ${member} alike, so which one the member id names cannot be said`,
    };
  }
  return both(
    family.present,
    named.length === 0 ? never : contains(family.members, named[0] as Scalar)
  );
}

/**
 * When a family's members exist: while the family's own condition holds and the set is not
 * empty, or, for one member, while the set holds that member.
 */
export function familyExistence(family: FamilyDef, member?: string): Existence {
  if (family.members.type.t !== "set") {
    return {
      unstated: `${family.members.path} is not a set, so which members exist cannot be said`,
    };
  }
  if (member === undefined) {
    return both(family.present, nonEmpty(family.members));
  }
  return both(family.present, memberHeld(family, member));
}

/**
 * Whether a snapshot's record of a node is there to be read: the snapshot names the node's scope
 * as open, or no declaration places the node in a scope. A host may leave the flags of a popup it
 * has shut as they were, so a record in a scope the snapshot does not name as open is stale.
 */
export function readableIn(model: Model, snapshot: Snapshot, node: string): boolean {
  const scope = model.nodes.get(node)?.scope ?? familyOf(model, node)?.family.scope;
  return scope === undefined || snapshot.openScopes.includes(scope);
}

/** The family whose pattern or one of whose members a node id names, and that member. */
export function familyOf(
  model: Model,
  node: string
): { readonly family: FamilyDef; readonly member?: string } | undefined {
  for (const family of model.families) {
    if (nodeId({ scope: family.scope, key: family.pattern }) === node) {
      return { family };
    }
    const member = familyMember(family, node);
    if (member !== undefined) {
      return { family, member };
    }
  }
  return undefined;
}

/**
 * When the control with this node id exists while its scope is shown: its own condition, or for
 * a family's pattern or member, the family's condition and what the set holds. A node the model
 * lacks counts as always there, as the problems about it say otherwise. Given recorded values, a
 * member is matched to the set's recorded elements by their spelling.
 */
export function existence(
  model: Model,
  node: string,
  recorded?: ReadonlyMap<Term, unknown>
): Existence {
  const def = model.nodes.get(node);
  if (def !== undefined) {
    return def.present;
  }
  const found = familyOf(model, node);
  if (found === undefined) {
    return undefined;
  }
  // over evidence a member is matched to the recorded elements by their spelling
  return recorded !== undefined && found.member !== undefined
    ? recordedFamilyExistence(found.family, found.member, recorded)
    : familyExistence(found.family, found.member);
}

/** The id of the claim each conditional control behind an existence rests on. */
function claimOf(model: Model, node: string): string[] {
  const def = model.nodes.get(node);
  if (def !== undefined) {
    return def.present === undefined ? [] : [presentId(node)];
  }
  const found = familyOf(model, node);
  return found === undefined
    ? []
    : [presentId(nodeId({ scope: found.family.scope, key: found.family.pattern }))];
}

/**
 * When a scope can be shown: always, unless it is a popup, which is shown only while a control
 * that opens it exists in a scope that can be shown. `claims` names the conditional openers.
 */
export function openWhen(
  model: Model,
  scopeId: string,
  seen: readonly string[] = []
): { readonly when: Existence; readonly claims: string[] } {
  if (model.scopes.get(scopeId)?.kind !== "popup") {
    return { when: undefined, claims: [] };
  }
  if (seen.includes(scopeId)) {
    return { when: never, claims: [] };
  }
  const parts = [...model.nodes.entries()]
    .filter(([, node]) => node.opens === scopeId)
    .map(([id, node]) => {
      const outer = openWhen(model, node.scope, [...seen, scopeId]);
      return {
        when  : both(node.present, outer.when),
        claims: [...claimOf(model, id), ...outer.claims],
      };
    });
  const claims = [...new Set(parts.flatMap((part) => part.claims))];
  const unstated = parts.find((part) => isUnstated(part.when))?.when;
  if (parts.some((part) => part.when === undefined)) {
    return { when: undefined, claims: [] };
  }
  if (unstated !== undefined) {
    return { when: unstated, claims };
  }
  const whens = parts.map((part) => part.when as Pred);
  return { when: whens.length === 0 ? never : or(...whens), claims };
}

/**
 * Whether every popup on the way to a scope has an opener that exists in some valid state, each
 * opener judged on its own. Nothing says a popup closes when its opener goes, so openers that
 * never exist together still show the scope; only a popup no opener can ever show cannot be.
 */
export function openersEver(
  model: Model,
  scopeId: string,
  assume: readonly Pred[],
  seen: readonly string[] = []
): "yes" | "no" | "unknown" {
  if (model.scopes.get(scopeId)?.kind !== "popup") {
    return "yes";
  }
  if (seen.includes(scopeId)) {
    return "no";
  }
  let unknown = false;
  for (const node of model.nodes.values()) {
    if (node.opens !== scopeId) {
      continue;
    }
    const own = node.present === undefined ? "yes" : satisfiable(node.present, assume).status;
    const outer = own === "no" ? "no" : openersEver(model, node.scope, assume, [...seen, scopeId]);
    if (own === "yes" && outer === "yes") {
      return "yes";
    }
    unknown ||= own === "unknown" || outer === "unknown";
  }
  return unknown ? "unknown" : "no";
}

/**
 * When a control in a scope can be pressed: it exists, and its scope can be shown. `claims` names
 * the declared presence conditions this rests on.
 */
export function reachableWhen(
  model: Model,
  node: string | undefined,
  scopeId: string
): { readonly when: Existence; readonly claims: string[] } {
  const open = openWhen(model, scopeId);
  if (node === undefined) {
    return open;
  }
  return {
    when  : both(existence(model, node), open.when),
    claims: [...new Set([...claimOf(model, node), ...open.claims])],
  };
}
