import { exclusiveGestureId, type Finding, type Frame } from "./check_frame";
import { effectsOf, takenFirst } from "./check_machines";
import { judgeBindings, normalizeChord } from "./keys";
import { hasEvent, type Verdict } from "./machine";
import { commandReachable } from "./machine_issues";
import { implId, type CommandSelector, type Model, type RouteDef, type Rule } from "./model";

export function selected(model: Model, selector: CommandSelector): string[] {
  if ("ids" in selector) {
    return [...selector.ids];
  }
  const except = selector.except ?? [];
  return [...model.commands.keys()].filter((id) => !except.includes(id));
}

/**
 * Tells whether a route exists on the platform a rule set is checked under. A hotkey needs key
 * events, a button or a menu row needs a press, and a gesture needs a row that can still fire.
 * `rests` names the exclusive gesture a verdict about a row past the start state rests on.
 */
function routeWorks(
  frame: Frame,
  route: RouteDef,
  from?: string
): { verdict: Verdict; rests: string[] } {
  if (route.via !== "gesture") {
    return { verdict: plainRouteWorks(frame, route, from), rests: [] };
  }
  const { model, profile } = frame;
  const def = route.machine === undefined ? undefined : model.machines.get(route.machine);
  if (def === undefined) {
    return { verdict: "no", rests: [] };
  }
  const { verdict, carried } = commandReachable(
    def,
    route.command,
    profile,
    frame.assume,
    takenFirst(model, def.id, route.node),
    effectsOf(model)
  );
  return { verdict, rests: carried ? [exclusiveGestureId(def.id)] : [] };
}

function plainRouteWorks(frame: Frame, route: RouteDef, from?: string): Verdict {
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
        judgeBindings(model, scope, [...profile.assume, ...frame.assume])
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
    const judged = routes.map((route) => routeWorks(frame, route, rule.scope));
    const verdicts = judged.map((entry) => entry.verdict);
    const working = routes.filter((_, i) => verdicts[i] === "yes");
    const undecided = routes.filter((_, i) => verdicts[i] === "unknown");
    const ok = working.some((route) => rule.anyOf.includes(route.via));
    const doubt = undecided.some((route) => rule.anyOf.includes(route.via));
    // a proof rests on a gesture only when no wanted route without one works, and a refutation on
    // every wanted route found not to work
    const wanted = judged.filter(
      (entry, i) => rule.anyOf.includes(routes[i].via) && entry.verdict === (ok ? "yes" : "no")
    );
    const standsAlone = ok && wanted.some((entry) => entry.rests.length === 0);
    const rests = standsAlone ? [] : [...new Set(wanted.flatMap((entry) => entry.rests))];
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
      ...(rests.length > 0 ? { given: rests } : {}),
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
  // every gesture judged to work or not to work bears on whether the editors agree
  const rests: string[] = [];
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
      .map((route) => ({ via: route.via, ...routeWorks(frame, route, impl.scope) }));
    rests.push(...judged.flatMap((entry) => (entry.verdict === "unknown" ? [] : entry.rests)));
    const vias = (allowed: readonly Verdict[]) =>
      new Set(judged.filter((entry) => allowed.includes(entry.verdict)).map((entry) => entry.via));
    viasByScope.set(implId(impl), vias(["yes"]));
    maybeByScope.set(implId(impl), vias(["yes", "unknown"]));
  }

  const commonOf = (sets: Set<string>[]) =>
    [...(sets[0] ?? [])].filter((via) => sets.every((vias) => vias.has(via)));
  const all = [...viasByScope.values()];
  const common = commonOf(all);
  const subject = `${rule.protocol}.${rule.action}`;
  const base = { rule: rule.id, tier: "static", subject } as const;
  const given = rests.length > 0 ? { given: [...new Set(rests)] } : {};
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
        ...given,
        status : "proved",
        message: `${all.length} editor(s) all offer it by ${common.join(", ") || "(none)"}`,
      },
    ];
  }
  const detail = [...viasByScope]
    .map(([scope, vias]) => `${scope}: ${[...vias].join(", ") || "no route"}`)
    .join("; ");
  return [
    { ...base, ...given, status: "violated", message: `editors share no kind of route: ${detail}` },
  ];
}
