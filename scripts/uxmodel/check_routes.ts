import {
  commandClaimsOf,
  exclusiveGestureId,
  requiresId,
  type Finding,
  type Frame,
} from "./check_frame";
import { surroundingsOf, effectsOf } from "./check_machines";
import { canOpen } from "./check_starts";
import { judgeBindings, keyCandidates, normalizeChord } from "./keys";
import { hasEvent, type Verdict } from "./machine";
import { commandReachable } from "./machine_issues";
import { implId, type CommandSelector, type Model, type RouteDef, type Rule } from "./model";
import { always, and, not, or, predText, type Pred } from "./predicate";
import { both, existence, isUnstated, openersEver, openWhen, reachableWhen } from "./presence";
import { satisfiable } from "./solve";

export function selected(model: Model, selector: CommandSelector): string[] {
  if ("ids" in selector) {
    return [...selector.ids];
  }
  const except = selector.except ?? [];
  return [...model.commands.keys()].filter((id) => !except.includes(id));
}

/** What a route is judged to do, and the claims a verdict about it rests on. */
interface Judged {
  readonly verdict: Verdict;
  /** The exclusive gestures a verdict about a row past the start state rests on. */
  readonly rests: string[];
  /** The command declarations a verdict about a gesture rests on. */
  readonly claims: string[];
  /** The declared presence conditions and preconditions a verdict about a control rests on. */
  readonly presence: string[];
  readonly where?: Pred;
  readonly absent?: boolean;
  readonly refused?: boolean;
  /** Why a verdict was left unknown, where that is a gap in what the model states. */
  readonly note?: string;
}

/**
 * Tells whether a route exists on the platform a rule set is checked under. A hotkey needs key
 * events, a button or a menu row needs a press, and a gesture needs a row that can still fire.
 */
function routeWorks(frame: Frame, route: RouteDef, from?: string, when?: Pred): Judged {
  if (route.via !== "gesture") {
    return { rests: [], claims: [], presence: [], ...plainRouteWorks(frame, route, from, when) };
  }
  const { model, profile } = frame;
  const assume = [...profile.assume, ...frame.assume];
  // the surface the gesture is made on, by its node or else by the machine it lists
  const surfaces =
    route.node !== undefined
      ? [route.node]
      : [...model.surfaces.values()]
          .filter((s) => route.machine !== undefined && s.machines.includes(route.machine))
          .map((s) => s.node);
  const shown = surfaces.map((node) =>
    reachableWhen(model, node, model.surfaces.get(node)?.scope ?? route.scope)
  );
  const presence = [...new Set(shown.flatMap((entry) => entry.claims))];
  // whether a gesture works in every state of a condition, or on a surface that exists only in
  // some states, is not modelled, unless the surface exists in no valid state at all
  if (when !== undefined || shown.some((entry) => entry.when !== undefined)) {
    const never = shown.every(
      ({ when: present }) =>
        present !== undefined &&
        !isUnstated(present) &&
        satisfiable(present, assume).status === "no"
    );
    return never && shown.length > 0
      ? { verdict: "no", rests: [], claims: [], presence, absent: true }
      : { verdict: "unknown", rests: [], claims: [], presence };
  }
  const def = route.machine === undefined ? undefined : model.machines.get(route.machine);
  // the machines of the gesture's surface, as the check reads them
  const machines =
    model.surfaces.get(route.node ?? "")?.machines ?? (def === undefined ? [] : [def.id]);
  const claims = commandClaimsOf(model, machines);
  if (def === undefined) {
    return { verdict: "no", rests: [], claims, presence };
  }
  const { verdict, carried } = commandReachable(
    def,
    route.command,
    profile,
    frame.assume,
    effectsOf(model),
    surroundingsOf(model, def.id, route.node, frame.assume)
  );
  return { verdict, rests: carried ? [exclusiveGestureId(def.id)] : [], claims, presence };
}

/** Turns a search for a state where a route fails into whether the route always works. */
function alwaysWorks(result: { readonly status: "yes" | "no" | "unknown" }): Verdict {
  return result.status === "no" ? "yes" : result.status === "yes" ? "no" : "unknown";
}

function plainRouteWorks(
  frame: Frame,
  route: RouteDef,
  from?: string,
  when?: Pred
): Omit<Judged, "rests" | "claims" | "presence"> & { readonly presence?: string[] } {
  const { model, profile } = frame;
  const assume = [...profile.assume, ...frame.assume];
  switch (route.via) {
    case "hotkey": {
      const chord = normalizeChord(route.chord ?? "");
      if (!hasEvent(profile, `key:${chord}`)) {
        return { verdict: "no" };
      }
      const scopes = from === undefined ? [...model.chains.keys()] : [from];
      if (when !== undefined) {
        // the binding has to take the key in every valid state where `when` holds
        const verdicts = scopes.flatMap((scope) => {
          const candidates = keyCandidates(model, scope, chord);
          const at = candidates.findIndex(
            (c) => c.keymap === route.keymap && c.command === route.command
          );
          if (at < 0) {
            return [];
          }
          const earlier = candidates.slice(0, at).map((c) => c.when);
          const takes = and(
            candidates[at].when,
            ...(earlier.length > 0 ? [not(or(...earlier))] : [])
          );
          return [alwaysWorks(satisfiable(and(when, not(takes)), assume))];
        });
        return { verdict: anyOf(verdicts) };
      }
      // a binding that an earlier keymap always takes is no way to run the command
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
      return {
        verdict: verdicts.includes("live")
          ? "yes"
          : verdicts.includes("unknown")
            ? "unknown"
            : "no",
      };
    }
    default: {
      if (!hasEvent(profile, "press") || !canOpen(model, route.scope)) {
        return { verdict: "no" };
      }
      return controlWorks(frame, route, when);
    }
  }
}

/**
 * Tells whether a press on a control runs the command. A control that exists only in some
 * states is a route only where it exists and its command may run. Its popup's openers may help
 * prove the route and never refute it, as nothing says a popup closes when its opener goes:
 * only a popup that no opener can ever show refutes it.
 */
function controlWorks(
  frame: Frame,
  route: RouteDef,
  when: Pred | undefined
): Omit<Judged, "rests" | "claims" | "presence"> & { readonly presence?: string[] } {
  const { model, profile } = frame;
  const assume = [...profile.assume, ...frame.assume];
  const { claims } = reachableWhen(model, route.node, route.scope);
  const row = route.node === undefined ? undefined : existence(model, route.node);
  const open = openWhen(model, route.scope).when;
  if (row === undefined && open === undefined) {
    return { verdict: "yes" };
  }
  const requires = model.commands.get(route.command)?.requires;
  const presence = [...claims, ...(requires === undefined ? [] : [requiresId(route.command)])];
  if (isUnstated(row) || isUnstated(open)) {
    return { verdict: "unknown", presence };
  }
  const own = row ?? always;
  if (when !== undefined) {
    const covers = alwaysWorks(satisfiable(and(when, not(own)), assume));
    if (covers !== "yes") {
      return { verdict: covers, presence, ...(covers === "no" ? { absent: true } : {}) };
    }
  }
  // a control there only while its command is refused runs nothing
  const runs = satisfiable(and(when ?? always, own, requires ?? always), assume).status;
  if (runs !== "yes") {
    const never = runs === "no" && satisfiable(and(when ?? always, own), assume).status === "no";
    return runs === "unknown"
      ? { verdict: "unknown", presence }
      : { verdict: "no", presence, ...(never ? { absent: true } : { refused: true }) };
  }
  if (open === undefined) {
    return { verdict: "yes", ...(when === undefined ? { where: own } : {}), presence };
  }
  const ever = openersEver(model, route.scope, assume);
  if (ever !== "yes") {
    return { verdict: ever, presence, ...(ever === "no" ? { absent: true } : {}) };
  }
  const shown =
    when === undefined
      ? satisfiable(and(open, own, requires ?? always), assume).status
      : alwaysWorks(satisfiable(and(when, not(open)), assume));
  if (shown === "yes") {
    return {
      verdict: "yes",
      ...(when === undefined ? { where: both(row, open) as Pred } : {}),
      presence,
    };
  }
  // the row and its openers are never there together, or `when` leaves an opener absent
  const note = shown === "no" ? "whether a popup outlives its opener is not stated" : undefined;
  return { verdict: "unknown", presence, ...(note === undefined ? {} : { note }) };
}

function anyOf(verdicts: readonly Verdict[]): Verdict {
  return verdicts.includes("yes") ? "yes" : verdicts.includes("unknown") ? "unknown" : "no";
}

export function checkRoute(frame: Frame, rule: Extract<Rule, { kind: "route" }>): Finding[] {
  const { model, profile } = frame;
  return selected(model, rule.commands).map((id): Finding => {
    const routes = model
      .routesTo(id)
      .filter((route) => rule.scope === undefined || model.reaches(rule.scope, route.scope));
    const judged = routes.map((route) => routeWorks(frame, route, rule.scope, rule.when));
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
    // a gesture's command declarations bear on the verdict only when no wanted plain route decides it
    const plain = ok && wanted.some((entry) => entry.claims.length === 0);
    const claims = plain ? [] : [...new Set(wanted.flatMap((entry) => entry.claims))];
    // a proof rests on a control's presence only when no wanted route that always exists works
    const unconditional = ok && wanted.some((entry) => entry.presence.length === 0);
    const presence = unconditional ? [] : [...new Set(wanted.flatMap((entry) => entry.presence))];
    const given = [...claims, ...rests, ...presence];
    // a route by a control that exists only in some states says where
    const have =
      [
        ...new Set(
          working.map((route) => {
            const where = judged[routes.indexOf(route)]?.where;
            return where === undefined ? route.via : `${route.via} where ${predText(where)}`;
          })
        ),
      ].join(", ") || "none";
    const when = rule.when === undefined ? "" : ` while ${predText(rule.when)}`;
    // a route through a control that is not there is no failure of the input profile
    const absent = judged.filter((entry) => entry.absent === true).length;
    const refused = judged.filter((entry) => entry.refused === true).length;
    const lost = routes.length - working.length - undecided.length - absent - refused;
    const where = rule.scope === undefined ? "" : ` from ${rule.scope}`;
    const gaps = undecided.flatMap((route) => judged[routes.indexOf(route)]?.note ?? []);
    const notes = gaps.length === 0 ? "" : `; ${[...new Set(gaps)].join("; ")}`;
    if (!ok && doubt) {
      return {
        rule   : rule.id,
        status : "unverified",
        tier   : "static",
        subject: id,
        message: `could not decide whether a route${where} by ${rule.anyOf.join(" or ")} works${when}; has ${have}${notes}`,
      };
    }
    return {
      ...(given.length > 0 ? { given } : {}),
      rule   : rule.id,
      status : ok ? "proved" : "violated",
      tier   : "static",
      subject: id,
      message: ok
        ? `reachable${where} by ${have}${when}`
        : `needs a route${where} by ${rule.anyOf.join(" or ")}${when}; has ${have}${
            lost > 0 ? `, and ${lost} route(s) that never work with ${profile.name} input` : ""
          }${
            absent === 0
              ? ""
              : rule.when === undefined
                ? `, and ${absent} route(s) through a control present in no valid state`
                : `, and ${absent} route(s) through a control that can be absent there`
          }${
            refused === 0
              ? ""
              : `, and ${refused} route(s) through a control present only where the command is refused`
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
  const claims: string[] = [];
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
    claims.push(...judged.flatMap((entry) => (entry.verdict === "unknown" ? [] : entry.claims)));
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
  // a shared kind of route other than a gesture decides the agreement without any gesture's
  // command declarations; otherwise every gesture judged bears on it
  const plain = common.some((via) => via !== "gesture");
  const named = [...new Set([...(plain ? [] : claims), ...rests])];
  const given = named.length > 0 ? { given: named } : {};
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
