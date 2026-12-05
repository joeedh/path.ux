import { type Finding, type Frame } from "./check_frame";
import { QuietPressTrace } from "./library";
import {
  firingRows,
  hasEvent,
  machineIssues,
  rowWrites,
  transitionText,
  whenBlocked,
  writesInto,
  type CommandWrites,
} from "./machine";
import { type Model, type Rule } from "./model";
import { always, and, never, not, or, predText, type Pred } from "./predicate";
import { implies, satisfiable, witnessText } from "./solve";
import { evalTraceRule } from "./trace_rules";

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
  // the half a trace decides is a trace rule from the library, reported in this rule's words.
  // A trace with no press compared says nothing about a handler
  const recorded =
    evidence.trace === undefined
      ? undefined
      : evalTraceRule(model, QuietPressTrace, evidence.trace);
  const presses = recorded?.checked ?? 0;
  for (const def of model.machines.values()) {
    const { sure, maybe } = firingRows(
      def,
      profile,
      frame.assume,
      takenFirst(model, def.id),
      commandWrites(model)
    );
    for (const t of [...sure, ...maybe]) {
      if (t.on !== "press" || (t.command === undefined && t.does === undefined)) {
        continue;
      }
      // a handler row is tested only by the presses that fired it
      const row = def.transitions.indexOf(t);
      const reached = (evidence.trace ?? []).filter(
        (event) => event.step?.machine === def.id && event.step.row === row
      );
      const tested =
        reached.length === 0 ? 0 : evalTraceRule(model, QuietPressTrace, reached).checked;
      const base = { rule: rule.id, tier: "static", subject: `${def.id}: ${transitionText(t)}` };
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
  if (out.length > 0) {
    return out;
  }
  return [
    presses === 0
      ? {
          rule   : rule.id,
          status : "proved",
          tier   : "static",
          subject: "machines",
          message: "no press row runs a command or a handler",
        }
      : {
          rule   : rule.id,
          status : "observed",
          tier   : "trace",
          subject: "machines",
          message: `${presses} press(es) were recorded, and none changed declared state`,
        },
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

/** Reads the writes each command of a model declares. */
export function commandWrites(model: Model): CommandWrites {
  return (id) => model.commands.get(id)?.writes;
}

export function checkMachines(
  frame: Frame,
  rule: Extract<Rule, { kind: "machines-sound" }>
): Finding[] {
  const { model, profile } = frame;
  const out: Finding[] = [];
  for (const def of model.machines.values()) {
    const before = out.length;
    const writes = commandWrites(model);
    const issues = machineIssues(def, profile, frame.assume, writes);
    const blocked = whenBlocked(def, writes);
    const taken = takenFirst(model, def.id);
    const inert = issues.filter((issue) => issue.kind === "inert-row").length;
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
      });
    }

    // a row that runs a command must not be able to fire while the command refuses, and a row
    // fires only where no earlier row for the same state and event matches
    def.transitions.forEach((t, index) => {
      const command = t.command === undefined ? undefined : model.commands.get(t.command);
      if (t.command === undefined) {
        return;
      }
      const subject = `${def.id}: ${t.from} --${t.on}--> ${t.to}`;
      if (command === undefined) {
        out.push({
          rule  : rule.id,
          status: "violated",
          tier  : "static",
          subject,
          message: `the row runs the unknown command ${t.command}`,
        });
      } else if (command.opaque) {
        out.push({
          rule  : rule.id,
          status: "unverified",
          tier  : "static",
          subject,
          message: `the row runs ${command.id}, whose availability is decided in opaque code`,
        });
      } else {
        const earlier = def.transitions
          .slice(0, index)
          .filter((other) => other.from === t.from && other.on === t.on)
          .map((other) => other.when ?? always);
        const requires = command.requires ?? always;
        const assume = [...profile.assume, ...frame.assume];
        // a press an earlier machine on the surface takes never reaches a row out of the start state
        const free = t.from === def.initial ? not(taken(t.on)) : always;
        const fires = and(t.when ?? always, not(or(...earlier)), free);
        const result = implies(and(def.when ?? always, fires), requires, assume);
        // at a row where `when` may no longer hold, a proof that needs it decides nothing
        const loose =
          result.status === "holds" && blocked.has(t) ? implies(fires, requires, assume) : result;
        const base = { rule: rule.id, tier: "static", subject } as const;
        // the row's handler runs before the command, so it may change what the command reads
        if (
          t.does !== undefined &&
          writesInto(rowWrites(def, { ...t, command: undefined }, writes), requires)
        ) {
          out.push({
            ...base,
            status : "unverified",
            message: `the row's handler ${t.does} runs before ${command.id} and may change what ${command.id} requires`,
          });
        } else if (result.status === "fails") {
          out.push({
            ...base,
            status : "violated",
            message: `the row can fire while ${command.id} refuses: ${witnessText(result.witness)}`,
          });
        } else if (result.status === "unknown") {
          out.push({ ...base, status: "unverified", message: result.reason });
        } else if (loose.status === "fails") {
          out.push({
            ...base,
            status : "unverified",
            message: `the row can fire while ${command.id} refuses (${witnessText(loose.witness)}) unless the machine's condition still holds here, and a handler or command on the way may change what it reads`,
          });
        } else if (loose.status === "unknown") {
          out.push({ ...base, status: "unverified", message: loose.reason });
        }
      }
    });

    if (out.length === before) {
      out.push({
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
    const result = implies(rule.within, handled.length === 0 ? never : or(...handled), assume);
    const base = { rule: rule.id, tier: "static", subject: surface.node } as const;
    // a rule about presses that cannot occur says nothing, as the `enabled` rule does
    if (!hasEvent(profile, "press") || satisfiable(rule.within, assume).status === "no") {
      return {
        ...base,
        status : "unverified",
        message: `no press with ${profile.name} input has ${predText(rule.within)}, so the rule says nothing`,
      };
    }
    if (result.status === "holds") {
      return { ...base, status: "proved", message: "every press has a declared row" };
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
