import { commandClaimsOf, exclusiveGestureId, type Finding, type Frame } from "./check_frame";
import { QuietPressTrace } from "./library";
import { hasEvent, transitionText } from "./machine";
import { commandStarts } from "./check_starts";
import { carriesFacts, firingRows, machineIssues, type Surroundings } from "./machine_issues";
import { MachinePaths, type Effects } from "./machine_paths";
import { type Model, type Rule } from "./model";
import { always, and, never, not, or, predText, type Pred } from "./predicate";
import { both, existence, isUnstated, openWhen } from "./presence";
import { implies, satisfiable, witnessText } from "./solve";
import { evalTraceRule, strayFrom, strayText } from "./trace_rules";

/**
 * A press that changes something leaves nothing to call off. A row that runs a command on the
 * press is a violation as written. A row that runs a handler is judged from a trace, since only
 * running it shows whether the handler changes declared state.
 */
export function checkQuietPress(
  frame: Frame,
  rule: Extract<Rule, { kind: "quiet-press" }>
): Finding[] {
  const { model, profile, evidence } = frame;
  const out: Finding[] = [];
  // a machine's steps from its first malformed one on are not read, and are reported once
  const stray = strayFrom(model, evidence.trace ?? []);
  const trace = evidence.trace?.map((event, index) => {
    const from = event.step === undefined ? undefined : stray.get(event.step.machine);
    return from === undefined || index < from.index ? event : { ...event, step: undefined };
  });
  for (const [machine, { index, surface }] of stray) {
    out.push({
      rule   : rule.id,
      status : "unverified",
      tier   : "trace",
      subject: machine,
      message: `input ${index} (${evidence.trace![index].input}): ${strayText(machine, surface)}, and no press of ${machine} from it on was compared`,
    });
  }
  // the half a trace decides is a trace rule from the library, reported in this rule's words.
  // A trace with no press compared says nothing about a handler
  const recorded = trace === undefined ? undefined : evalTraceRule(model, QuietPressTrace, trace);
  const presses = recorded?.checked ?? 0;
  // a press row judged never to fire out of a state other than the start may rest on carried facts
  const rests: string[] = [];
  for (const def of model.machines.values()) {
    const { sure, maybe, carried } = firingRows(
      def,
      profile,
      frame.assume,
      effectsOf(model),
      surroundingsOf(model, def.id, undefined, frame.assume)
    );
    const unfired = def.transitions.filter(
      (t) =>
        t.on === "press" &&
        (t.command !== undefined || t.does !== undefined) &&
        !sure.includes(t) &&
        !maybe.includes(t)
    );
    if (unfired.some((t) => carried.includes(t))) {
      rests.push(exclusiveGestureId(def.id));
    }
    for (const t of [...sure, ...maybe]) {
      if (t.on !== "press" || (t.command === undefined && t.does === undefined)) {
        continue;
      }
      // a handler row is tested only by the presses that fired it
      const row = def.transitions.indexOf(t);
      const reached = (trace ?? []).filter(
        (event) => event.step?.machine === def.id && event.step.row === row
      );
      const tested =
        reached.length === 0 ? 0 : evalTraceRule(model, QuietPressTrace, reached).checked;
      // whether a start row fires reads no state a row's command left, so it rests on no command
      const claims = t.from === def.initial ? [] : commandClaimsOf(model, [def.id]);
      const base = {
        rule   : rule.id,
        tier   : "static",
        subject: `${def.id}: ${transitionText(t)}`,
        ...(claims.length > 0 ? { given: claims } : {}),
      };
      if (t.command !== undefined && maybe.includes(t)) {
        out.push({
          ...base,
          status : "unverified",
          tier   : "static",
          message: `runs ${t.command} on the press itself, if the row can fire, which could not be decided`,
        });
      } else if (t.command !== undefined) {
        out.push({
          ...base,
          status : "violated",
          tier   : "static",
          message: `runs ${t.command} on the press itself, so nothing can call it off`,
        });
      } else if (tested === 0) {
        out.push({
          ...base,
          status : "unverified",
          tier   : "static",
          message:
            evidence.trace === undefined
              ? `runs the handler ${t.does} on the press, and only a trace shows whether that changes declared state`
              : `runs the handler ${t.does} on the press, and no recorded press that fired this row was compared`,
        });
      }
    }
  }
  for (const hit of recorded?.hits ?? []) {
    out.push({
      rule   : rule.id,
      status : "violated",
      tier   : "trace",
      subject: `input ${hit.index} (${hit.event.input})`,
      message: `the press changed ${hit.changed.join(", ")}`,
    });
  }
  // a press whose state after had not settled is not compared, and the rest still stands
  const waits = (recorded?.unsettled ?? []).map((entry): Finding => ({
    rule   : rule.id,
    status : "unverified",
    tier   : "trace",
    subject: `input ${entry.index} (${entry.event.input})`,
    message: `the press was not compared, because ${entry.why}`,
  }));
  if (out.length > 0) {
    return [...out, ...waits];
  }
  // a press row judged never to fire may rest on what any machine's commands declare
  const given = [...commandClaimsOf(model, [...model.machines.keys()]), ...rests];
  return [
    presses === 0
      ? {
          rule   : rule.id,
          status : "proved",
          tier   : "static",
          subject: "machines",
          message: "no press row runs a command or a handler",
          ...(given.length > 0 ? { given } : {}),
        }
      : {
          rule   : rule.id,
          status : "observed",
          tier   : "trace",
          subject: "machines",
          message: `${presses} press(es) were recorded, and none changed declared state`,
        },
    ...waits,
  ];
}

/**
 * Says when a machine listed before `machine` on a surface takes an event in its start state.
 * Without a surface named, the machine is judged on every surface that lists it, so the event is
 * taken only when it is taken on each of them.
 */
export function takenFirst(model: Model, machine: string, surface?: string) {
  const surfaces = [...model.surfaces.values()].filter(
    (def) => def.machines.includes(machine) && (surface === undefined || def.node === surface)
  );
  return (event: string): Pred =>
    surfaces.length === 0
      ? never
      : and(
          ...surfaces.map((def) => {
            const before = def.machines.slice(0, def.machines.indexOf(machine));
            return or(
              ...before.flatMap((id) => {
                const other = model.machines.get(id);
                const guards = (other?.transitions ?? [])
                  .filter((t) => t.from === other?.initial && t.on === event)
                  .map((t) => t.when ?? always);
                return guards.length === 0 ? [] : [and(other?.when ?? always, or(...guards))];
              })
            );
          })
        );
}

/**
 * Gathers what the rest of a model does to a machine, judged on one surface or, without one, on
 * every surface that lists it. `assume` rules out a machine that starts on a command first only
 * where its start row cannot fire under it.
 */
export function surroundingsOf(
  model: Model,
  machine: string,
  surface?: string,
  assume: readonly Pred[] = []
): Surroundings {
  return {
    takenFirst: takenFirst(model, machine, surface),
    takers    : (event) => takersOf(model, machine, event, surface),
    starts    : commandStarts(model, machine, assume),
  };
}

/**
 * Names the machines listed before a machine on its surfaces that may take an event in their
 * start state: they have a start row on it, and the machines before them do not always take it.
 */
function takersOf(model: Model, machine: string, event: string, surface?: string): string[] {
  const names = [...model.surfaces.values()]
    .filter(
      (def) => def.machines.includes(machine) && (surface === undefined || def.node === surface)
    )
    .flatMap((def) =>
      def.machines.slice(0, def.machines.indexOf(machine)).filter((id) => {
        const other = model.machines.get(id);
        const guards = (other?.transitions ?? [])
          .filter((t) => t.from === other?.initial && t.on === event)
          .map((t) => t.when ?? always);
        const takes = and(
          other?.when ?? always,
          or(...guards),
          not(takenFirst(model, id, def.node)(event))
        );
        return guards.length > 0 && satisfiable(takes).status !== "no";
      })
    );
  return [...new Set(names)];
}

/** Reads the writes each command of a model declares, and the model's derived terms. */
export function effectsOf(model: Model): Effects {
  return { commandWrites: (id) => model.commands.get(id)?.writes, definitions: model.definitions };
}

export function checkMachines(
  frame: Frame,
  rule: Extract<Rule, { kind: "machines-sound" }>
): Finding[] {
  const { model, profile } = frame;
  const out: Finding[] = [];
  for (const def of model.machines.values()) {
    const before = out.length;
    const effects = effectsOf(model);
    const around = surroundingsOf(model, def.id, undefined, frame.assume);
    const issues = machineIssues(def, profile, frame.assume, effects, around);
    const paths = new MachinePaths(def, {
      profile,
      assume: frame.assume,
      ...around,
      effects,
    });
    const inert = issues.filter((issue) => issue.kind === "inert-row").length;
    const exclusive = { given: [exclusiveGestureId(def.id)] };
    for (const issue of issues) {
      // a row that only this platform cannot fire is no fault of the table
      if (issue.kind === "inert-row") {
        continue;
      }
      out.push({
        rule   : rule.id,
        status : issue.undecided ? "unverified" : "violated",
        tier   : "static",
        subject: `${def.id}: ${issue.subject}`,
        message: issue.message,
        ...(issue.carried ? exclusive : {}),
      });
    }
    const unreachable = (state: string) =>
      issues.find(
        (issue) => issue.kind === "unreachable-state" && issue.subject === state && !issue.undecided
      );

    // a row that runs a command must not be able to fire while the command refuses
    def.transitions.forEach((t, index) => {
      const command = t.command === undefined ? undefined : model.commands.get(t.command);
      if (t.command === undefined) {
        return;
      }
      const base = {
        rule   : rule.id,
        tier   : "static",
        subject: `${def.id}: ${t.from} --${t.on}--> ${t.to}`,
      } as const;
      if (command === undefined) {
        out.push({
          ...base,
          status : "violated",
          message: `the row runs the unknown command ${t.command}`,
        });
        return;
      }
      if (command.opaque) {
        out.push({
          ...base,
          status : "unverified",
          message: `the row runs ${command.id}, whose availability is decided in opaque code`,
        });
        return;
      }
      const answer = paths.holds(
        index,
        command.requires ?? always,
        `the requirement of ${command.id}`
      );
      const lost = unreachable(t.from);
      if (answer.status === "never" && lost !== undefined) {
        out.push({
          ...base,
          status : "violated",
          message: `the row never fires, because no sequence of events leads to its state ${t.from}`,
          ...(lost.carried || paths.carriedInto(index) ? exclusive : {}),
        });
      } else if (answer.status === "violated") {
        out.push({
          ...base,
          status : "violated",
          message: `the row can fire while ${command.id} refuses: ${answer.witness}`,
        });
      } else if (answer.status === "unverified") {
        out.push({
          ...base,
          status : "unverified",
          message: `could not decide whether the row can fire while ${command.id} refuses: ${answer.reason}`,
        });
      }
    });

    if (out.length === before) {
      // the universal claims about states past the start rest on the facts carried there
      const carries =
        paths.carriesFacts() || carriesFacts(def, profile, frame.assume, effects, around);
      out.push({
        ...(carries ? exclusive : {}),
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: def.id,
        message: `${def.transitions.length} rows: none is dead, every state is reachable and can return, and every held state can be cancelled with ${profile.name} events${
          inert > 0 ? `; ${inert} row(s) cannot fire with ${profile.name} input` : ""
        }`,
      });
    }
  }
  return out;
}

export function checkSurfaces(
  frame: Frame,
  rule: Extract<Rule, { kind: "surfaces-declared" }>
): Finding[] {
  return [...frame.model.surfaces.values()].map((surface): Finding => {
    const base = { rule: rule.id, tier: "static", subject: surface.node } as const;
    if (surface.rawHandlers > 0) {
      return {
        ...base,
        status : "unverified",
        message: `${surface.rawHandlers} pointer handler(s) here are code the model cannot read`,
      };
    }
    if (surface.machines.length === 0) {
      return {
        ...base,
        status : "violated",
        message: "takes pointer input and declares no machine",
      };
    }
    return {
      ...base,
      status : "proved",
      message: `every pointer handler is a declared machine: ${surface.machines.join(" > ")}`,
    };
  });
}

export function checkPressCovered(
  frame: Frame,
  rule: Extract<Rule, { kind: "press-covered" }>
): Finding[] {
  const { model, profile } = frame;
  return [...model.surfaces.values()].map((surface): Finding => {
    const handled = surface.machines.map((id) => {
      const def = model.machines.get(id);
      const guards = (def?.transitions ?? [])
        .filter((t) => t.from === def?.initial && t.on === "press")
        .map((t) => t.when ?? always);
      return and(def?.when ?? always, guards.length === 0 ? never : or(...guards));
    });
    const assume = [...profile.assume, ...frame.assume];
    // a surface that exists only in some states takes presses only there; its popup's openers
    // narrow that only for a violation, since nothing says a popup closes when its opener goes
    const present = existence(model, surface.node);
    const open = openWhen(model, surface.scope).when;
    const base = { rule: rule.id, tier: "static", subject: surface.node } as const;
    if (isUnstated(present)) {
      return { ...base, status: "unverified", message: present.unstated };
    }
    if (isUnstated(open)) {
      return { ...base, status: "unverified", message: open.unstated };
    }
    const takes = handled.length === 0 ? never : or(...handled);
    const within = present === undefined ? rule.within : and(rule.within, present);
    const wide = implies(within, takes, assume);
    const shown = both(present, open);
    const result =
      wide.status !== "fails" || shown === undefined || isUnstated(shown)
        ? wide
        : implies(and(rule.within, shown), takes, assume);
    // a rule about presses that cannot occur says nothing, as the `enabled` rule does
    if (!hasEvent(profile, "press") || satisfiable(within, assume).status === "no") {
      return {
        ...base,
        status : "unverified",
        message: `no press with ${profile.name} input has ${predText(rule.within)}, so the rule says nothing`,
      };
    }
    if (wide.status === "holds") {
      return { ...base, status: "proved", message: "every press has a declared row" };
    }
    if (result.status === "holds") {
      const facts = wide.status === "fails" ? ` with ${witnessText(wide.witness)}` : "";
      return {
        ...base,
        status : "unverified",
        message: `a press${facts} has no declared row once the popup's opener has gone, and whether a popup outlives its opener is not stated`,
      };
    }
    if (result.status === "fails") {
      const facts = witnessText(result.witness);
      return {
        ...base,
        status : "violated",
        message: `no declared row takes or ignores a press${facts ? ` with ${facts}` : ""}`,
      };
    }
    return { ...base, status: "unverified", message: result.reason };
  });
}
