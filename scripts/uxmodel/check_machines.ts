import { type Finding, type Frame } from "./check_frame";
import { QuietPressTrace } from "./library";
import { firingRows, hasEvent, machineIssues, transitionText } from "./machine";
import { type Rule } from "./model";
import { always, and, never, not, or, predText } from "./predicate";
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
    for (const t of firingRows(def, profile, frame.assume)) {
      if (t.on !== "press" || (t.command === undefined && t.does === undefined)) {
        continue;
      }
      const base = { rule: rule.id, tier: "static", subject: `${def.id}: ${transitionText(t)}` };
      if (t.command !== undefined) {
        out.push({
          ...base,
          status : "violated",
          tier   : "static",
          message: `runs ${t.command} on the press itself, so nothing can call it off`,
        });
      } else if (presses === 0) {
        out.push({
          ...base,
          status : "unverified",
          tier   : "static",
          message: `runs the handler ${t.does} on the press, and only a trace shows whether that changes declared state`,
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

export function checkMachines(
  frame: Frame,
  rule: Extract<Rule, { kind: "machines-sound" }>
): Finding[] {
  const { model, profile } = frame;
  const out: Finding[] = [];
  for (const def of model.machines.values()) {
    const before = out.length;
    const issues = machineIssues(def, profile, frame.assume);
    const inert = issues.filter((issue) => issue.kind === "inert-row").length;
    for (const issue of issues) {
      // a row that only this platform cannot fire is no fault of the table
      if (issue.kind === "inert-row") {
        continue;
      }
      out.push({
        rule   : rule.id,
        status : "violated",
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
        const fires = and(def.when ?? always, t.when ?? always, not(or(...earlier)));
        const result = implies(fires, command.requires ?? always, [
          ...profile.assume,
          ...frame.assume,
        ]);
        if (result.status !== "holds") {
          out.push({
            rule  : rule.id,
            status: result.status === "fails" ? "violated" : "unverified",
            tier  : "static",
            subject,
            message:
              result.status === "fails"
                ? `the row can fire while ${command.id} refuses: ${witnessText(result.witness)}`
                : result.reason,
          });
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
