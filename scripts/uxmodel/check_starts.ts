import { keyCandidates, normalizeChord } from "./keys";
import { hasEvent, rowProblem, startCommand, type Profile } from "./machine";
import { type CommandStart, type CommandStarts } from "./machine_paths";
import { type Model } from "./model";
import { always, and, never, not, or, type Pred } from "./predicate";
import { existence, isUnstated, openWhen } from "./presence";
import { satisfiable } from "./solve";

/** Tells whether a scope can be brought up: any scope but a popup that no control opens. */
export function canOpen(model: Model, scopeId: string, seen: readonly string[] = []): boolean {
  if (model.scopes.get(scopeId)?.kind !== "popup") {
    return true;
  }
  return (
    !seen.includes(scopeId) &&
    [...model.nodes.values()].some(
      (node) => node.opens === scopeId && canOpen(model, node.scope, [...seen, scopeId])
    )
  );
}

/**
 * Lists, for each well-formed row that starts a machine on a command, the parts of its condition:
 * the machine's own condition with `pre`, read before the command ran, then the row's guard, read
 * after it.
 */
function startParts(model: Model, machine: string, command: string, pre: Pred): Pred[][] {
  const def = model.machines.get(machine);
  if (def === undefined) {
    return [];
  }
  return def.transitions.flatMap((t, i) =>
    startCommand(t.on) === command && rowProblem(def, i) === undefined
      ? [[and(def.when ?? always, pre), t.when ?? always]]
      : []
  );
}

/** What a command needs to start a machine, or why it never does, and the machines tried before it. */
type RouteCondition =
  | { readonly pre: Pred; readonly before: readonly string[]; readonly doubt?: string }
  | { readonly none: string };

/**
 * Says when a command runs by a route that starts a machine, as the mock host does it: by a key
 * binding or a control, never by a gesture, with the machine's editor active.
 */
function routeCondition(
  model: Model,
  machine: string,
  command: string,
  profile: Profile
): RouteCondition {
  const surfaces = [...model.surfaces.values()];
  const scopes = [
    ...new Set(surfaces.filter((s) => s.machines.includes(machine)).map((s) => s.scope)),
  ];
  const def = model.commands.get(command);
  if (def === undefined) {
    return { none: `${command} is not a command of the model` };
  }
  if (scopes.length === 0) {
    return { none: `no surface lists ${machine}, so no command reaches it` };
  }
  const conditions: Pred[] = [];
  const unstated: string[] = [];
  for (const route of model.routesTo(command)) {
    if (route.via === "gesture") {
      continue;
    }
    if (route.via !== "hotkey") {
      // a control that exists only in some states runs the command only there, and one whose
      // states cannot be said is taken as always there, with a doubt. An opener's condition is
      // a doubt as well, since nothing says a popup closes when its opener goes
      if (hasEvent(profile, "press") && canOpen(model, route.scope)) {
        const when = route.node === undefined ? undefined : existence(model, route.node);
        const open = openWhen(model, route.scope).when;
        if (isUnstated(when)) {
          unstated.push(when.unstated);
        }
        if (isUnstated(open)) {
          unstated.push(open.unstated);
        } else if (open !== undefined) {
          unstated.push(`whether the popup ${route.scope} outlives its opener is not stated`);
        }
        conditions.push(when === undefined || isUnstated(when) ? always : when);
      }
      continue;
    }
    const chord = normalizeChord(route.chord ?? "");
    if (!hasEvent(profile, `key:${chord}`)) {
      continue;
    }
    // the key reaches the keymaps of the editor the surface is in, which must be active
    for (const scope of scopes) {
      const candidates = keyCandidates(model, scope, chord);
      const at = candidates.findIndex(
        (candidate) => candidate.keymap === route.keymap && candidate.command === command
      );
      if (at >= 0) {
        const earlier = candidates.slice(0, at).map((candidate) => candidate.when);
        conditions.push(
          and(candidates[at].when, ...(earlier.length > 0 ? [not(or(...earlier))] : []))
        );
      }
    }
  }
  if (conditions.length === 0) {
    return {
      none: `${command} has no route with ${profile.name} input other than a gesture, and a gesture starts no machine`,
    };
  }
  // the host gives the command to the first machine in its order that takes it
  const before = scopes.flatMap((scope) => {
    const order = surfaces.filter((s) => s.scope === scope).flatMap((s) => s.machines);
    return order.slice(0, order.indexOf(machine));
  });
  return {
    pre   : and(def.requires ?? always, or(...conditions)),
    before: [...new Set(before)].filter((id) => id !== machine),
    ...(unstated.length > 0 ? { doubt: unstated.join(", and ") } : {}),
  };
}

/**
 * Splits the machines tried before `machine` that start on a command into those that may take it
 * first and those that never can. A rival never can when each of its start rows has a part that
 * cannot hold under the assumptions; one that cannot be decided counts. `assumed` holds the parts
 * of the rivals ruled out only because of the assumptions, which a proof then rests on.
 */
export function startRivals(
  model: Model,
  machine: string,
  command: string,
  profile: Profile,
  assume: readonly Pred[]
): { readonly rivals: string[]; readonly assumed: Pred[] } {
  const start = routeCondition(model, machine, command, profile);
  const rivals: string[] = [];
  const assumed: Pred[] = [];
  if ("none" in start) {
    return { rivals, assumed };
  }
  const fails = (parts: readonly Pred[], under: readonly Pred[]) =>
    parts.some((part) => satisfiable(part, under).status === "no");
  for (const id of start.before) {
    const rows = startParts(model, id, command, start.pre);
    if (rows.length === 0) {
      continue;
    }
    if (!rows.every((parts) => fails(parts, assume))) {
      rivals.push(id);
    } else if (!rows.every((parts) => fails(parts, []))) {
      assumed.push(...rows.flat());
    }
  }
  return { rivals, assumed };
}

/**
 * Says when a command starts a machine, as the mock host does it: after the command ran by a
 * key binding or a control, the first machine at its start state on a surface of the active
 * editor that has a matching `command:` row takes the row. A command run by a gesture starts no
 * machine, since that input already belongs to the gesture. An earlier machine whose start row
 * cannot fire under the assumptions takes nothing first.
 */
export function commandStarts(
  model: Model,
  machine: string,
  assume: readonly Pred[] = []
): CommandStarts {
  return (command: string, profile: Profile): CommandStart => {
    const start = routeCondition(model, machine, command, profile);
    if ("none" in start) {
      return { pre: never, none: start.none };
    }
    const opaque = model.commands.get(command)?.opaque === true;
    const { rivals } = startRivals(model, machine, command, profile, assume);
    const doubts = [
      ...(start.doubt === undefined ? [] : [start.doubt]),
      ...(opaque ? [`${command} decides in code the model cannot read whether it runs`] : []),
      ...(rivals.length > 0
        ? [`${rivals.join(", ")} also start on ${command} and may take it first`]
        : []),
    ];
    return {
      pre: start.pre,
      ...(doubts.length > 0 ? { doubt: doubts.join(", and ") } : {}),
    };
  };
}
