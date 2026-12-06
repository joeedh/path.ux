import { type FamilyDef, type Model, type Snapshot } from "./model";
import { spelledBy } from "./presence";

/**
 * What became of an anchor when it was looked up in a running app. A tour or a debugger acts on
 * the outcome: press what `open` lists, report a refusal, or say that the anchor has moved.
 */
export type AnchorOutcome =
  | { readonly outcome: "ready"; readonly node: string }
  | { readonly outcome: "disabled"; readonly node: string; readonly refusal?: string }
  /** The app has asked whether the node's command may run and has no answer yet. */
  | { readonly outcome: "pending"; readonly node: string }
  /** The node exists and is not drawn. Pressing the listed nodes in order brings it up. */
  | { readonly outcome: "closed"; readonly node: string; readonly open: readonly string[] }
  /** The node sits in a popup that no declared control opens. */
  | { readonly outcome: "unreachable"; readonly node: string; readonly scope: string }
  | { readonly outcome: "no-such-member"; readonly family: string; readonly member: string }
  /** No node has this id. `moved` lists nodes with the same key in other scopes. */
  | { readonly outcome: "unknown"; readonly moved: readonly string[] };

/** Lists the controls to press, outermost first, to bring a scope up, or names what blocks it. */
export function pathTo(
  model: Model,
  scopeId: string,
  isOpen: (scope: string) => boolean
): { open: string[] } | { blocked: string } {
  const open: string[] = [];
  for (const at of model.ancestry(scopeId)) {
    if (at.kind !== "popup" || isOpen(at.id)) {
      continue;
    }
    const opener = [...model.nodes.values()].find((node) => node.opens === at.id);
    if (opener === undefined) {
      return { blocked: at.id };
    }
    open.unshift(`${opener.scope}/${opener.key}`);
  }
  return { open };
}

function familyOf(model: Model, id: string): { family: FamilyDef; member: string } | undefined {
  for (const family of model.families) {
    const prefix = `${family.scope}/${family.pattern.slice(0, -1)}`;
    if (id.startsWith(prefix)) {
      return { family, member: id.slice(prefix.length) };
    }
  }
  return undefined;
}

/** Looks an anchor up in one snapshot. */
export function resolveAnchor(model: Model, snapshot: Snapshot, id: string): AnchorOutcome {
  const isOpen = (scopeId: string) => snapshot.openScopes.includes(scopeId);
  const enabledOf = (command?: string): AnchorOutcome => {
    const state = command === undefined ? undefined : snapshot.commands.get(command);
    if (state?.pending === true) {
      return { outcome: "pending", node: id };
    }
    return state === undefined || state.enabled
      ? { outcome: "ready", node: id }
      : { outcome: "disabled", node: id, refusal: state.refusal };
  };

  const node = model.nodes.get(id);
  if (node !== undefined) {
    const path = pathTo(model, node.scope, isOpen);
    if ("blocked" in path) {
      return { outcome: "unreachable", node: id, scope: path.blocked };
    }
    return path.open.length > 0
      ? { outcome: "closed", node: id, open: path.open }
      : enabledOf(node.command);
  }

  const hit = familyOf(model, id);
  if (hit !== undefined) {
    const members = snapshot.values.get(hit.family.members);
    // a member id names the elements spelled as it, and an ordered set is recorded as a list
    const exists =
      typeof members === "object" &&
      members !== null &&
      Symbol.iterator in members &&
      spelledBy(members as Iterable<unknown>, hit.member).length > 0;
    return exists
      ? enabledOf(hit.family.command)
      : {
          outcome: "no-such-member",
          family : `${hit.family.scope}/${hit.family.pattern}`,
          member : hit.member,
        };
  }

  const key = id.slice(id.indexOf("/") + 1);
  const moved = [...model.nodes.values()]
    .filter((other) => other.key === key)
    .map((other) => `${other.scope}/${other.key}`)
    .sort();
  return { outcome: "unknown", moved };
}

/**
 * Lists every anchor a model declares and how to reach it from a state with every popup shut.
 * It needs no running app, so it answers for controls that are not drawn.
 */
export function anchorMap(model: Model): string {
  const lines: string[] = [];
  const ids = [...model.nodes.keys()].sort();
  for (const id of ids) {
    const path = pathTo(model, model.nodes.get(id)!.scope, () => false);
    if ("blocked" in path) {
      lines.push(`${id}: unreachable, nothing opens ${path.blocked}`);
    } else {
      lines.push(
        path.open.length > 0 ? `${id}: press ${path.open.join(", then ")}` : `${id}: shown`
      );
    }
  }
  for (const family of model.families) {
    lines.push(`${family.scope}/${family.pattern}: one for each of ${family.members.path}`);
  }
  return lines.join("\n");
}
