import { type Finding, type Frame } from "./check_frame";
import { commandWrites } from "./check_machines";
import { judgeBindings, normalizeChord } from "./keys";
import { commandReachable, hasEvent, type Verdict } from "./machine";
import { implId, type CommandSelector, type Model, type RouteDef, type Rule } from "./model";
import { always, and, or, type Pred } from "./predicate";

export function selected(model: Model, selector: CommandSelector): string[] {
  if ("ids" in selector) {
    return [...selector.ids];
  }
  const except = selector.except ?? [];
  return [...model.commands.keys()].filter((id) => !except.includes(id));
}

/** Says when a machine listed before `machine` on a surface takes an event in its start state. */
function takenFirst(model: Model, surface: string | undefined, machine: string) {
  const ids = model.surfaces.get(surface ?? "")?.machines ?? [];
  const before = ids.slice(0, Math.max(0, ids.indexOf(machine)));
  return (event: string): Pred =>
    or(
      ...before.flatMap((id) => {
        const def = model.machines.get(id);
        const guards = (def?.transitions ?? [])
          .filter((t) => t.from === def?.initial && t.on === event)
          .map((t) => t.when ?? always);
        return guards.length === 0 ? [] : [and(def?.when ?? always, or(...guards))];
      })
    );
}

/**
 * Tells whether a route exists on the platform a rule set is checked under. A hotkey needs key
 * events, a button or a menu row needs a press, and a gesture needs a row that can still fire.
 */
function routeWorks(frame: Frame, route: RouteDef, from?: string): Verdict {
  const { model, profile } = frame;
  switch (route.via) {
    case "hotkey": {
      const chord = normalizeChord(route.chord ?? "");
      if (!hasEvent(profile, `key:${chord}`)) {
        return "no";
      }
      // a binding that an earlier keymap always takes is no way to run the command
      const scopes = from === undefined ? [...model.chains.keys()] : [from];
      const verdicts = scopes.flatMap((scope) =>
        judgeBindings(model, scope, frame.assume)
          .filter(
            ({ candidate }) =>
              candidate.keymap === route.keymap &&
              candidate.command === route.command &&
              candidate.chord === chord
          )
          .map((entry) => entry.verdict)
      );
      return verdicts.includes("live") ? "yes" : verdicts.includes("unknown") ? "unknown" : "no";
    }
    case "gesture": {
      const def = route.machine === undefined ? undefined : model.machines.get(route.machine);
      return def === undefined
        ? "no"
        : commandReachable(
            def,
            route.command,
            profile,
            frame.assume,
            takenFirst(model, route.node, def.id),
            commandWrites(model)
          );
    }
    default:
      return hasEvent(profile, "press") && canOpen(model, route.scope) ? "yes" : "no";
  }
}

/** Tells whether a scope can be brought up: any scope but a popup that no control opens. */
function canOpen(model: Model, scopeId: string, seen: readonly string[] = []): boolean {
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

export function checkRoute(frame: Frame, rule: Extract<Rule, { kind: "route" }>): Finding[] {
  const { model, profile } = frame;
  return selected(model, rule.commands).map((id): Finding => {
    const routes = model
      .routesTo(id)
      .filter((route) => rule.scope === undefined || model.reaches(rule.scope, route.scope));
    const verdicts = routes.map((route) => routeWorks(frame, route, rule.scope));
    const working = routes.filter((_, i) => verdicts[i] === "yes");
    const undecided = routes.filter((_, i) => verdicts[i] === "unknown");
    const ok = working.some((route) => rule.anyOf.includes(route.via));
    const doubt = undecided.some((route) => rule.anyOf.includes(route.via));
    const have = [...new Set(working.map((route) => route.via))].join(", ") || "none";
    const lost = routes.length - working.length - undecided.length;
    const where = rule.scope === undefined ? "" : ` from ${rule.scope}`;
    if (!ok && doubt) {
      return {
        rule   : rule.id,
        status : "unverified",
        tier   : "static",
        subject: id,
        message: `could not decide whether a route${where} by ${rule.anyOf.join(" or ")} works; has ${have}`,
      };
    }
    return {
      rule   : rule.id,
      status : ok ? "proved" : "violated",
      tier   : "static",
      subject: id,
      message: ok
        ? `reachable${where} by ${have}`
        : `needs a route${where} by ${rule.anyOf.join(" or ")}; has ${have}${
            lost > 0 ? `, and ${lost} route(s) that never work with ${profile.name} input` : ""
          }`,
    };
  });
}

export function checkConsistentVia(
  frame: Frame,
  rule: Extract<Rule, { kind: "consistent-via" }>
): Finding[] {
  const { model } = frame;
  const viasByScope = new Map<string, Set<string>>();
  // the routes that work, plus those that could not be decided
  const maybeByScope = new Map<string, Set<string>>();
  for (const impl of model.implementations) {
    const command = impl.actions[rule.action];
    if (impl.protocol.name !== rule.protocol || command === undefined) {
      continue;
    }
    const judged = model
      .routesTo(command)
      .filter((route) => model.reaches(impl.scope, route.scope))
      .map((route) => ({ via: route.via, works: routeWorks(frame, route, impl.scope) }));
    const vias = (allowed: readonly Verdict[]) =>
      new Set(judged.filter((entry) => allowed.includes(entry.works)).map((entry) => entry.via));
    viasByScope.set(implId(impl), vias(["yes"]));
    maybeByScope.set(implId(impl), vias(["yes", "unknown"]));
  }

  const commonOf = (sets: Set<string>[]) =>
    [...(sets[0] ?? [])].filter((via) => sets.every((vias) => vias.has(via)));
  const all = [...viasByScope.values()];
  const common = commonOf(all);
  const subject = `${rule.protocol}.${rule.action}`;
  const base = { rule: rule.id, tier: "static", subject } as const;
  if (all.length > 0 && common.length === 0 && commonOf([...maybeByScope.values()]).length > 0) {
    return [
      {
        ...base,
        status : "unverified",
        message: "could not decide whether the editors share a kind of route",
      },
    ];
  }
  if (all.length === 0 || common.length > 0) {
    return [
      {
        ...base,
        status : "proved",
        message: `${all.length} editor(s) all offer it by ${common.join(", ") || "(none)"}`,
      },
    ];
  }
  const detail = [...viasByScope]
    .map(([scope, vias]) => `${scope}: ${[...vias].join(", ") || "no route"}`)
    .join("; ");
  return [{ ...base, status: "violated", message: `editors share no kind of route: ${detail}` }];
}
