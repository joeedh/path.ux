import { normalizeChord, type RuleSet } from "./check";
import { type Model, type Rule, type Snapshot } from "./model";
import { predText } from "./predicate";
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
    lines.push(`state ${term.path}: ${typeText(term.type)} (${how})`);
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
    const routes = model.routesTo(command.id).map((route) => {
      if (route.via === "hotkey") {
        return `  route hotkey ${normalizeChord(route.chord ?? "")} in ${route.scope} (keymap ${route.keymap})`;
      }
      return `  route ${route.via} ${route.node ?? route.scope}`;
    });
    lines.push(...routes.sort());
  }

  for (const node of byKey(model.nodes.values(), (item) => `${item.scope}/${item.key}`)) {
    const roles = node.roles.length > 0 ? ` roles ${node.roles.join(", ")}` : "";
    const subject = node.subject ? ` on ${node.subject}` : "";
    lines.push(`node ${node.scope}/${node.key}${roles}${subject}`);
  }

  for (const keymap of byKey(model.keymaps.values(), (item) => item.id)) {
    const when = keymap.when ? ` when ${predText(keymap.when)}` : "";
    lines.push(`keymap ${keymap.id}${when}`);
    for (const binding of keymap.bindings) {
      lines.push(`  ${normalizeChord(binding.chord)} -> ${binding.command}`);
    }
  }

  for (const chain of byKey(model.chains.values(), (item) => item.scope)) {
    const tail: string[] = [];
    if (model.keyFallbacks.screenKeymap !== undefined) {
      tail.push(model.keyFallbacks.screenKeymap);
    }
    if (model.keyFallbacks.otherEditors) {
      tail.push("(every other editor)");
    }
    lines.push(`keys ${chain.scope}: ${[...chain.keymaps, ...tail].join(" > ")}`);
  }

  for (const impl of byKey(
    model.implementations,
    (item) => `${item.scope} ${item.protocol.name}`
  )) {
    const of = impl.args.kind ? `<${impl.args.kind.name}>` : "";
    lines.push(`implements ${impl.protocol.name}${of} in ${impl.scope}`);
    for (const [slot, term] of Object.entries(impl.state)) {
      lines.push(`  ${slot} = ${term.path}`);
    }
    for (const [action, command] of Object.entries(impl.actions)) {
      lines.push(`  ${action} = ${command}`);
    }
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
      return `require route by ${rule.anyOf.join(" | ")} for ${who}`;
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
  }
}

/** Renders a rule set, one rule to a line with its reason beneath. */
export function rulesText(rules: RuleSet): string {
  const lines = [`ruleset ${rules.name}`];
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
  for (const term of byKey(model.terms.values(), (item) => item.path)) {
    if (snapshot.values.has(term)) {
      lines.push(`state ${term.path} = ${valueText(snapshot.values.get(term))}`);
    }
  }
  for (const [id, state] of byKey(snapshot.commands, ([key]) => key)) {
    lines.push(`command ${id} ${state.enabled ? "enabled" : `disabled: ${state.refusal ?? ""}`}`);
  }
  for (const [id, state] of byKey(snapshot.nodes, ([key]) => key)) {
    const present = state.present ? "present" : "absent";
    const enabled = state.enabled ? "enabled" : `disabled: ${state.refusal ?? ""}`;
    lines.push(`node ${id} ${present}${state.present ? ` ${enabled}` : ""}`);
  }
  return lines.join("\n");
}
