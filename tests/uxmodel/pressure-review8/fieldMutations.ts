// Forms made by changing one field that names something to another name of the same sort
import { type SchemaJSON } from "../../../scripts/uxmodel/json";

type Path = readonly (string | number)[];
type Loose = Record<string, unknown>;

/** A field that names something, and the names it may be changed to. */
interface Site {
  readonly at: Path;
  readonly sort: string;
  readonly names: readonly string[];
}

function sites(json: SchemaJSON): Site[] {
  const out: Site[] = [];
  const unique = (names: readonly string[]) => [...new Set(names)];
  const commands = unique(json.commands.map((c) => c.id));
  const scopes = unique(json.scopes.map((s) => s.id));
  const keymaps = unique(json.keymaps.map((k) => k.id));
  const machines = unique(json.machines.map((m) => m.id));
  const kinds = unique(json.kinds.map((k) => k.name));
  const terms = unique(json.declaredTerms);
  const surfaces = unique(json.surfaces.map((s) => s.node));
  const nodes = unique([
    ...json.nodes.map((n) => {
      const { scope, kind, subject } = n.id;
      return `${scope}/${kind === undefined ? subject : `${kind}:${subject}`}`;
    }),
    ...json.families.map((f) => `${f.scope}/${f.pattern}`),
  ]);
  const add = (at: Path, sort: string, names: readonly string[], value: unknown) => {
    if (typeof value === "string") {
      out.push({ at, sort, names });
    }
  };
  // review 9: fields that name a way, a part of a node's key, a parent scope or a pattern
  const vias = ["hotkey", "menu", "button", "gesture", "search"];
  const keyKinds = unique(json.nodes.flatMap((n) => (n.id.kind === undefined ? [] : [n.id.kind])));
  const subjects = unique(json.nodes.map((n) => n.id.subject));
  const patterns = unique([...json.families.map((f) => f.pattern), "item:*", "flat", "a*b*"]);
  json.routes.forEach((r, i) => add(["routes", i, "via"], "via", vias, r.via));
  // a node key's parts take the next three names of their sort, which keeps the forms few
  const near = (names: readonly string[], current: string) => {
    const at = names.indexOf(current);
    return [1, 2, 3].map((k) => names[(at + k) % names.length]!).filter((n) => n !== current);
  };
  json.nodes.forEach((n, i) => {
    if (n.id.kind !== undefined) {
      add(["nodes", i, "id", "kind"], "node key", near(keyKinds, n.id.kind), n.id.kind);
    }
    add(["nodes", i, "id", "subject"], "node key", near(subjects, n.id.subject), n.id.subject);
  });
  json.scopes.forEach((s, i) =>
    out.push({
      at   : ["scopes", i, "parent"],
      sort : "parent",
      names: scopes.filter((id) => id !== s.id),
    })
  );
  json.families.forEach((f, i) => add(["families", i, "pattern"], "pattern", patterns, f.pattern));

  json.routes.forEach((r, i) => {
    add(["routes", i, "command"], "command", commands, r.command);
    add(["routes", i, "scope"], "scope", scopes, r.scope);
    add(["routes", i, "node"], "node", r.via === "gesture" ? surfaces : nodes, r.node);
    add(["routes", i, "keymap"], "keymap", keymaps, r.keymap);
    add(["routes", i, "machine"], "machine", machines, r.machine);
  });
  json.nodes.forEach((n, i) => {
    add(["nodes", i, "command"], "command", commands, n.command);
    add(["nodes", i, "id", "scope"], "scope", scopes, n.id.scope);
    n.writes?.forEach((p, j) => add(["nodes", i, "writes", j], "term", terms, p));
  });
  json.keymaps.forEach((k, i) =>
    k.bindings.forEach((b, j) =>
      add(["keymaps", i, "bindings", j, "command"], "command", commands, b.command)
    )
  );
  json.chains.forEach((c, i) => {
    add(["chains", i, "scope"], "scope", scopes, c.scope);
    c.keymaps.forEach((k, j) => add(["chains", i, "keymaps", j], "keymap", keymaps, k));
    add(["chains", i, "handler"], "keymap", keymaps, c.handler);
  });
  add(["keyFallbacks", "screenKeymap"], "keymap", keymaps, json.keyFallbacks.screenKeymap);
  json.machines.forEach((m, i) => {
    const states = unique([m.initial, ...m.transitions.flatMap((t) => [t.from, t.to])]);
    add(["machines", i, "initial"], "state", states, m.initial);
    m.transitions.forEach((t, j) => {
      add(["machines", i, "transitions", j, "from"], "state", states, t.from);
      add(["machines", i, "transitions", j, "to"], "state", states, t.to);
      add(["machines", i, "transitions", j, "command"], "command", commands, t.command);
    });
  });
  json.surfaces.forEach((s, i) => {
    add(["surfaces", i, "node"], "node", nodes, s.node);
    add(["surfaces", i, "scope"], "scope", scopes, s.scope);
    s.machines.forEach((m, j) => add(["surfaces", i, "machines", j], "machine", machines, m));
  });
  json.families.forEach((f, i) => {
    add(["families", i, "scope"], "scope", scopes, f.scope);
    add(["families", i, "command"], "command", commands, f.command);
    add(["families", i, "members"], "term", terms, f.members);
  });
  json.implementations.forEach((impl, i) => {
    add(["implementations", i, "scope"], "scope", scopes, impl.scope);
    add(["implementations", i, "args", "kind"], "kind", kinds, impl.args.kind);
    for (const [slot, p] of Object.entries(impl.state)) {
      add(["implementations", i, "state", slot], "term", terms, p);
    }
    for (const [action, c] of Object.entries(impl.actions)) {
      add(["implementations", i, "actions", action], "command", commands, c);
    }
  });
  json.kinds.forEach((k, i) => add(["kinds", i, "parent"], "kind", kinds, k.parent));
  json.commands.forEach((c, i) => {
    c.reads.forEach((p, j) => add(["commands", i, "reads", j], "term", terms, p));
    c.writes?.forEach((p, j) => add(["commands", i, "writes", j], "term", terms, p));
  });
  json.bindings.forEach((b, i) => add(["bindings", i, "path"], "term", terms, b.path));
  json.definitions.forEach((d, i) => add(["definitions", i, "term"], "term", terms, d.term));
  return out;
}

function dig(value: unknown, at: Path): unknown {
  return at.reduce<unknown>((v, key) => (v as Loose)[key], value);
}

/** Every form made by changing one naming field to each other name of its sort. */
export function* fieldChanges(
  json: SchemaJSON
): Generator<{ readonly form: SchemaJSON; readonly what: string; readonly sort: string }> {
  for (const site of sites(json)) {
    const current = dig(json, site.at);
    for (const name of site.names) {
      if (name === current) {
        continue;
      }
      const form = structuredClone(json);
      const parent = dig(form, site.at.slice(0, -1)) as Loose;
      parent[site.at[site.at.length - 1]] = name;
      yield { form, what: `${site.at.join(".")} = ${name}`, sort: site.sort };
    }
  }
}
