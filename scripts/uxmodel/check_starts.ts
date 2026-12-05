import { keyCandidates, normalizeChord } from "./keys";
import { hasEvent, rowProblem, startCommand, type Profile } from "./machine";
import { type CommandStart, type CommandStarts } from "./machine_paths";
import { type Model } from "./model";
import { always, and, never, not, or, type Pred } from "./predicate";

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

/** Tells whether a machine has a well-formed row that starts it on a command. */
function startsOn(model: Model, machine: string, command: string): boolean {
  const def = model.machines.get(machine);
  return (def?.transitions ?? []).some(
    (t, i) => startCommand(t.on) === command && rowProblem(def!, i) === undefined
  );
}

/**
 * Says when a command starts a machine, as the mock host does it: after the command ran by a
 * key binding or a control, the first machine at its start state on a surface of the active
 * editor that has a matching `command:` row takes the row. A command run by a gesture starts no
 * machine, since that input already belongs to the gesture.
 */
export function commandStarts(model: Model, machine: string): CommandStarts {
  const surfaces = [...model.surfaces.values()];
  const scopes = [
    ...new Set(surfaces.filter((s) => s.machines.includes(machine)).map((s) => s.scope)),
  ];
  return (command: string, profile: Profile): CommandStart => {
    const def = model.commands.get(command);
    if (def === undefined) {
      return { pre: never, none: `${command} is not a command of the model` };
    }
    if (scopes.length === 0) {
      return { pre: never, none: `no surface lists ${machine}, so no command reaches it` };
    }
    const conditions: Pred[] = [];
    for (const route of model.routesTo(command)) {
      if (route.via === "gesture") {
        continue;
      }
      if (route.via !== "hotkey") {
        if (hasEvent(profile, "press") && canOpen(model, route.scope)) {
          conditions.push(always);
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
        pre : never,
        none: `${command} has no route with ${profile.name} input other than a gesture, and a gesture starts no machine`,
      };
    }
    // the host gives the command to the first machine in its order that takes it
    const before = scopes.flatMap((scope) => {
      const order = surfaces.filter((s) => s.scope === scope).flatMap((s) => s.machines);
      return order.slice(0, order.indexOf(machine));
    });
    const rivals = [...new Set(before)].filter(
      (id) => id !== machine && startsOn(model, id, command)
    );
    const doubts = [
      ...(def.opaque ? [`${command} decides in code the model cannot read whether it runs`] : []),
      ...(rivals.length > 0
        ? [`${rivals.join(", ")} also start on ${command} and may take it first`]
        : []),
    ];
    return {
      pre: and(def.requires ?? always, or(...conditions)),
      ...(doubts.length > 0 ? { doubt: doubts.join(", and ") } : {}),
    };
  };
}
