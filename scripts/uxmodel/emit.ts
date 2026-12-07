import { type RuleSet } from "./check";
import { actionText, keyOrderText, normalizeChord } from "./keys";
import { transitionText } from "./machine";
import {
  implId,
  writesText,
  type CommandState,
  type Model,
  type NodeState,
  type Rule,
  type Snapshot,
} from "./model";
import { predText, type Term } from "./predicate";
import { traceRuleText } from "./trace_rules";
import { namedTypesIn, typeDefinitionText, typeText } from "./types";

function byKey<T>(items: Iterable<T>, key: (item: T) => string): T[] {
  return [...items].sort((a, b) => key(a).localeCompare(key(b)));
}

/** Renders a live value. Sets print their members in order; a variant prints its tag first. */
export function valueText(value: unknown): string {
  if (value === undefined || value === null) {
    return "unset";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (typeof value === "object" && Symbol.iterator in value) {
    return `{${[...(value as Iterable<unknown>)].map(valueText).join(", ")}}`;
  }
  if (typeof value === "object" && "tag" in value) {
    const fields = Object.entries(value)
      .filter(([name]) => name !== "tag")
      .map(([name, field]) => `${name}: ${valueText(field)}`);
    return fields.length > 0 ? `${String(value.tag)} { ${fields.join(", ")} }` : String(value.tag);
  }
  return JSON.stringify(value);
}

/**
 * Renders everything a model declares, in a stable order, so that two emissions of one build
 * compare equal and a change shows up as a small diff.
 */
export function schemaText(model: Model): string {
  const lines: string[] = [];

  for (const k of byKey(model.kinds.values(), (item) => item.name)) {
    lines.push(k.parent ? `kind ${k.name} in ${k.parent.name}` : `kind ${k.name}`);
  }

  const types = new Map<string, string>();
  for (const term of model.terms.values()) {
    for (const named of namedTypesIn(term.type)) {
      const text = typeDefinitionText(named);
      if (text !== undefined) {
        types.set(text, text);
      }
    }
  }
  lines.push(...[...types.keys()].sort());

  for (const term of byKey(model.terms.values(), (item) => item.path)) {
    const binding = model.bindings.get(term);
    const how = term.fact
      ? "fact"
      : binding === undefined
        ? "unbound"
        : binding.watched
          ? "watched"
          : "polled";
    const definition = model.definitions.find((entry) => entry.term === term);
    const type = `${typeText(term.type)}${term.none === undefined ? "" : ` none ${String(term.none)}`}`;
    lines.push(
      definition === undefined
        ? `state ${term.path}: ${type} (${how})`
        : `state ${term.path}: ${type} = ${predText(definition.is)}`
    );
  }

  for (const s of byKey(model.scopes.values(), (item) => item.id)) {
    const parent = s.parent ? ` of ${s.parent}` : "";
    lines.push(`scope ${s.id} ${s.kind}${parent} "${s.title}"`);
  }

  for (const command of byKey(model.commands.values(), (item) => item.id)) {
    lines.push(`command ${command.id} "${command.name}"`);
    if (command.requires !== undefined) {
      lines.push(`  requires ${predText(command.requires)}`);
    }
    if (command.opaque) {
      const reads = command.reads.map((term) => term.path).sort();
      lines.push(`  available when (opaque) reads ${reads.join(", ") || "nothing declared"}`);
    }
    if (command.writes !== undefined) {
      const writes = command.writes.map((term) => term.path).sort();
      lines.push(`  writes ${writes.join(", ") || "nothing"}`);
    }
    if (command.undoable !== undefined) {
      lines.push(command.undoable ? "  undoable" : "  not undoable");
    }
    if (command.asynchronous !== undefined) {
      lines.push(command.asynchronous ? "  finishes later" : "  finishes at once");
    }
    const routes = model.routesTo(command.id).map((route) => {
      if (route.via === "hotkey") {
        return `  route hotkey ${normalizeChord(route.chord ?? "")} in ${route.scope} (keymap ${route.keymap})`;
      }
      if (route.via === "gesture") {
        return `  route gesture on ${route.node} (machine ${route.machine})`;
      }
      return `  route ${route.via} ${route.node ?? route.scope}`;
    });
    lines.push(...routes.sort());
  }

  for (const node of byKey(model.nodes.values(), (item) => `${item.scope}/${item.key}`)) {
    const roles = node.roles.length > 0 ? ` roles ${node.roles.join(", ")}` : "";
    const subject = node.subject ? ` on ${node.subject}` : "";
    const opens = node.opens ? ` opens ${node.opens}` : "";
    const size = node.size === undefined ? "" : ` size ${node.size}`;
    const writes = node.writes === undefined ? "" : ` writes ${writesText(node.writes)}`;
    const present = node.present === undefined ? "" : ` present when ${predText(node.present)}`;
    lines.push(
      `node ${node.scope}/${node.key}${roles}${subject}${opens}${writes}${size}${present}`
    );
  }

  for (const family of byKey(model.families, (item) => `${item.scope}/${item.pattern}`)) {
    const size = family.size === undefined ? "" : ` size ${family.size}`;
    const present = family.present === undefined ? "" : ` present when ${predText(family.present)}`;
    const runs = `${family.command ? ` runs ${family.command}` : ""}${size}${present}`;
    lines.push(
      `nodes ${family.scope}/${family.pattern} roles ${family.roles.join(", ")} for each of ${family.members.path}${runs}`
    );
  }

  for (const keymap of byKey(model.keymaps.values(), (item) => item.id)) {
    const when = keymap.when ? ` when ${predText(keymap.when)}` : "";
    lines.push(`keymap ${keymap.id}${when}`);
    for (const binding of keymap.bindings) {
      const only = binding.when ? ` when ${predText(binding.when)}` : "";
      lines.push(`  ${normalizeChord(binding.chord)} -> ${actionText(binding)}${only}`);
    }
  }

  for (const chain of byKey(model.chains.values(), (item) => item.scope)) {
    lines.push(`keys ${chain.scope}: ${keyOrderText(model, chain.scope)}`);
  }

  lines.push(...model.hostNotes.map((note) => `dispatch ${note}`));
  if (model.refusalWrites.length > 0) {
    lines.push(`refusal writes ${model.refusalWrites.map((term) => term.path).join(", ")}`);
  }

  for (const def of byKey(model.machines.values(), (item) => item.id)) {
    const when = def.when ? ` when ${predText(def.when)}` : "";
    lines.push(`machine ${def.id} starts ${def.initial}${when}`);
    lines.push(...def.transitions.map((t) => `  ${transitionText(t)}`));
  }

  for (const surface of byKey(model.surfaces.values(), (item) => item.node)) {
    const raw = surface.rawHandlers > 0 ? ` > (${surface.rawHandlers} undeclared handler)` : "";
    lines.push(`pointer ${surface.node}: ${surface.machines.join(" > ") || "(none)"}${raw}`);
  }

  for (const impl of byKey(
    model.implementations,
    (item) => `${implId(item)} ${item.protocol.name}`
  )) {
    const of = impl.args.kind ? `<${impl.args.kind.name}>` : "";
    lines.push(`implements ${impl.protocol.name}${of} in ${implId(impl)}`);
    for (const [slot, term] of Object.entries(impl.state)) {
      lines.push(`  ${slot} = ${term.path}`);
    }
    for (const [action, command] of Object.entries(impl.actions)) {
      lines.push(`  ${action} = ${command}`);
    }
  }

  for (const waiver of model.waivers) {
    lines.push(`waive ${waiver.rule} for ${waiver.subject}`, `  why ${waiver.why}`);
  }

  return lines.join("\n");
}

function ruleText(rule: Rule): string {
  switch (rule.kind) {
    case "route": {
      const who =
        "ids" in rule.commands
          ? rule.commands.ids.join(", ")
          : `every command${rule.commands.except?.length ? ` except ${rule.commands.except.join(", ")}` : ""}`;
      const from = rule.scope === undefined ? "" : ` from ${rule.scope}`;
      const when = rule.when === undefined ? "" : ` when ${predText(rule.when)}`;
      return `require route by ${rule.anyOf.join(" | ")}${from} for ${who}${when}`;
    }
    case "enabled":
      return `${rule.expect ? "require" : "forbid"} enabled ${rule.command} when ${predText(rule.when)}`;
    case "invariant":
      return `invariant ${predText(rule.holds)}`;
    case "unique-keys":
      return "require unique node keys in each scope";
    case "no-dead-bindings":
      return "forbid key bindings that can never run";
    case "consistent-chords":
      return `require the same hotkey for ${rule.protocol}.${rule.action} in every editor`;
    case "valid-state":
      return "require every bound state to fit its declared type";
    case "machines-sound":
      return "require every machine to be free of dead rows, traps and held states with no cancel";
    case "surfaces-declared":
      return "require every pointer surface to respond only through declared machines";
    case "controls-follow-commands":
      return "require every drawn control to be enabled exactly while its command may run";
    case "quiet-press":
      return "forbid a press from changing anything before the pointer lifts, holds or moves";
    case "press-covered":
      return `require a declared row for every press where ${predText(rule.within)}`;
    case "no-borrowed-keys":
      return "forbid a key pressed in one editor from running another editor's binding";
    case "consistent-via":
      return `require one common kind of route for ${rule.protocol}.${rule.action} in every editor`;
    case "min-target":
      return `require every pressable control to be at least ${rule.min} pixels on its shorter side`;
    case "max-controls":
      return `forbid more than ${rule.max} controls with the role ${rule.role} in one scope`;
    case "trace":
      return traceRuleText(rule);
    case "custom":
      return `${rule.text} (checked in code)`;
  }
}

/** Renders a rule set, one rule to a line with its reason beneath. */
export function rulesText(rules: RuleSet): string {
  const lines = [`ruleset ${rules.name}${rules.profile ? ` for ${rules.profile.name} input` : ""}`];
  if (rules.profile !== undefined && rules.profile.lacks.length > 0) {
    lines.push(`  lacks ${rules.profile.lacks.join(", ")}`);
  }
  for (const pred of rules.profile?.assume ?? []) {
    lines.push(`  assume ${predText(pred)}`);
  }
  for (const rule of rules.rules) {
    lines.push(`rule ${rule.id}: ${ruleText(rule)}`, `  why ${rule.why}`);
  }
  return lines.join("\n");
}

/** Renders one snapshot of live state against the model it was taken from. */
export function snapshotText(model: Model, snapshot: Snapshot): string {
  const lines = [
    `snapshot active ${snapshot.activeScope ?? "(none)"} open ${[...snapshot.openScopes].sort().join(", ")}`,
  ];
  // the state, answers and controls of the snapshot, or of one instance indented under it
  const body = (
    values: ReadonlyMap<Term, unknown>,
    commands: ReadonlyMap<string, CommandState>,
    nodes: ReadonlyMap<string, NodeState>,
    indent: string
  ) => {
    for (const term of byKey(model.terms.values(), (item) => item.path)) {
      if (values.has(term)) {
        lines.push(`${indent}state ${term.path} = ${valueText(values.get(term))}`);
      }
    }
    for (const [id, state] of byKey(commands, ([key]) => key)) {
      const answer = state.enabled ? "enabled" : `disabled: ${state.refusal ?? ""}`;
      lines.push(`${indent}command ${id} ${state.pending === true ? "pending" : answer}`);
    }
    for (const [id, state] of byKey(nodes, ([key]) => key)) {
      const present = state.present ? "present" : "absent";
      const enabled = state.enabled ? "enabled" : `disabled: ${state.refusal ?? ""}`;
      lines.push(`${indent}node ${id} ${present}${state.present ? ` ${enabled}` : ""}`);
    }
  };
  body(snapshot.values, snapshot.commands, snapshot.nodes, "");
  for (const record of byKey(snapshot.instances ?? [], (item) => item.id)) {
    const open =
      record.openScopes === undefined ? "" : ` open ${[...record.openScopes].sort().join(", ")}`;
    const inUse = record.id === snapshot.activeInstance ? " in use" : "";
    lines.push(`instance ${record.id} of ${record.scope}${inUse}${open}`);
    body(record.values, record.commands ?? new Map(), record.nodes ?? new Map(), "  ");
  }
  return lines.join("\n");
}
