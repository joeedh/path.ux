import { familyMember, nodeId, type FamilyDef, type Model } from "./model";
import { and, contains, never, nonEmpty, or, type Pred } from "./predicate";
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

// the element of the members' set a member's id names, as the host spells it in the node id
function memberValue(family: FamilyDef, member: string): string | number | boolean | Unstated {
  const type = family.members.type;
  const element = type.t === "set" ? type.of : type;
  const unstated = {
    unstated: `${family.members.path} holds ${element.t} elements, and which one the member id ${member} names cannot be said`,
  };
  switch (element.t) {
    case "ref":
    case "string":
    case "enum":
      return member;
    case "number": {
      // only the host's own spelling of a number names it, so `01` and `1e0` name nothing known
      const value = Number(member);
      return Number.isFinite(value) && String(value) === member ? value : unstated;
    }
    case "bool":
      return member === "true" ? true : member === "false" ? false : unstated;
    default:
      return unstated;
  }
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
  const value = memberValue(family, member);
  if (typeof value === "object") {
    return value;
  }
  return both(family.present, contains(family.members, value));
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
 * lacks counts as always there, as the problems about it say otherwise.
 */
export function existence(model: Model, node: string): Existence {
  const def = model.nodes.get(node);
  if (def !== undefined) {
    return def.present;
  }
  const found = familyOf(model, node);
  return found === undefined ? undefined : familyExistence(found.family, found.member);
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
