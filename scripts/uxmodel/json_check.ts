import { nodeIdProblem, printNodeId } from "./ids";

// Checks the structure of a schema read from JSON before any of it is built, so that a
// malformed file is refused whole and never yields a model the checker decides anything about

type Obj = Readonly<Record<string, unknown>>;

const SCOPE_KINDS = ["editor", "header", "popup"];
const VIAS = ["hotkey", "menu", "button", "gesture", "search"];
const PLAIN_RULES = [
  "unique-keys",
  "no-dead-bindings",
  "valid-state",
  "machines-sound",
  "surfaces-declared",
  "controls-follow-commands",
  "quiet-press",
  "no-borrowed-keys",
];

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScalar(value: unknown): boolean {
  return typeof value === "string" || typeof value === "boolean" || typeof value === "number";
}

/** Collects the problems of one form, each with the place it was found. */
class FormCheck {
  readonly problems: string[] = [];
  readonly kinds = new Set<string>();
  readonly paths = new Set<string>();
  readonly commands = new Set<string>();
  readonly nodes = new Set<string>();
  readonly scopes = new Set<string>();
  readonly keymaps = new Set<string>();
  readonly machines = new Set<string>();

  /** Adds a declared name, and refuses one that is declared twice. */
  declare(names: Set<string>, name: string | undefined, at: string, what: string) {
    if (name === undefined) {
      return;
    }
    if (names.has(name)) {
      this.fail(at, `declares the ${what} ${name} a second time`);
    }
    names.add(name);
  }

  /** Refuses a name that no entry of the form declares. */
  known(names: ReadonlySet<string>, value: unknown, at: string, what: string) {
    if (typeof value !== "string" || !names.has(value)) {
      this.fail(at, `names the ${what} ${JSON.stringify(value)}, which the form does not declare`);
    }
  }

  scope(value: unknown, at: string) {
    this.known(this.scopes, value, at, "scope");
  }

  fail(at: string, message: string) {
    this.problems.push(`${at}: ${message}`);
  }

  obj(value: unknown, at: string): Obj | undefined {
    if (!isObj(value)) {
      this.fail(at, "expected an object");
      return undefined;
    }
    return value;
  }

  list(value: unknown, at: string): readonly unknown[] {
    if (!Array.isArray(value)) {
      this.fail(at, "expected a list");
      return [];
    }
    return value;
  }

  /** Checks one field of an object against a test, and returns its value when it passes. */
  field(
    o: Obj,
    key: string,
    at: string,
    test: (v: unknown) => boolean,
    what: string,
    optional = false
  ) {
    const value = o[key];
    if (value === undefined) {
      if (!optional) {
        this.fail(`${at}.${key}`, `is missing, and needs ${what}`);
      }
      return undefined;
    }
    if (!test(value)) {
      this.fail(`${at}.${key}`, `expected ${what}, got ${JSON.stringify(value)}`);
      return undefined;
    }
    return value;
  }

  str(o: Obj, key: string, at: string, optional = false): string | undefined {
    return this.field(o, key, at, (v) => typeof v === "string", "a string", optional) as
      string | undefined;
  }

  bool(o: Obj, key: string, at: string, optional = false) {
    this.field(o, key, at, (v) => typeof v === "boolean", "a boolean", optional);
  }

  num(o: Obj, key: string, at: string, optional = false) {
    this.field(o, key, at, (v) => typeof v === "number", "a number", optional);
  }

  oneOf(o: Obj, key: string, at: string, values: readonly string[], optional = false) {
    this.field(o, key, at, (v) => values.includes(v as string), values.join(" | "), optional);
  }

  strings(value: unknown, at: string): string[] {
    const out: string[] = [];
    this.list(value, at).forEach((item, i) => {
      if (typeof item === "string") {
        out.push(item);
      } else {
        this.fail(`${at}[${i}]`, "expected a string");
      }
    });
    return out;
  }

  path(value: unknown, at: string) {
    if (typeof value !== "string" || !this.paths.has(value)) {
      this.fail(
        at,
        `names the term ${JSON.stringify(value)}, which the list of terms does not hold`
      );
    }
  }

  pathList(value: unknown, at: string) {
    this.list(value, at).forEach((item, i) => this.path(item, `${at}[${i}]`));
  }

  kind(value: unknown, at: string) {
    if (typeof value !== "string" || !this.kinds.has(value)) {
      this.fail(
        at,
        `names the kind ${JSON.stringify(value)}, which the list of kinds does not hold`
      );
    }
  }

  command(value: unknown, at: string) {
    if (typeof value !== "string" || !this.commands.has(value)) {
      this.fail(at, `names the command ${JSON.stringify(value)}, which the form does not declare`);
    }
  }

  node(value: unknown, at: string) {
    if (typeof value !== "string" || !this.nodes.has(value)) {
      this.fail(at, `names the node ${JSON.stringify(value)}, which the form does not declare`);
    }
  }

  type(value: unknown, at: string) {
    const o = this.obj(value, at);
    if (o === undefined) {
      return;
    }
    switch (o.t) {
      case "bool":
      case "number":
      case "string":
        return;
      case "enum":
        this.str(o, "name", at);
        this.strings(o.values, `${at}.values`);
        return;
      case "variant": {
        this.str(o, "name", at);
        const tags = this.obj(o.tags, `${at}.tags`) ?? {};
        for (const [tag, fields] of Object.entries(tags)) {
          for (const [name, f] of Object.entries(this.obj(fields, `${at}.tags.${tag}`) ?? {})) {
            this.type(f, `${at}.tags.${tag}.${name}`);
          }
        }
        return;
      }
      case "ref":
        this.kind(o.kind, `${at}.kind`);
        return;
      case "optional":
        this.type(o.of, `${at}.of`);
        return;
      case "set":
        this.type(o.of, `${at}.of`);
        this.bool(o, "ordered", at);
        return;
      default:
        this.fail(`${at}.t`, `${JSON.stringify(o.t)} is not a type`);
    }
  }

  pred(value: unknown, at: string) {
    const o = this.obj(value, at);
    if (o === undefined) {
      return;
    }
    switch (o.op) {
      case "const":
        this.bool(o, "value", at);
        return;
      case "and":
      case "or":
        this.list(o.args, `${at}.args`).forEach((arg, i) => this.pred(arg, `${at}.args[${i}]`));
        return;
      case "not":
        this.pred(o.arg, `${at}.arg`);
        return;
      case "eq":
      case "contains":
        this.path(o.term, `${at}.term`);
        this.field(o, "value", at, isScalar, "a string, number or boolean");
        return;
      case "in":
        this.path(o.term, `${at}.term`);
        this.list(o.values, `${at}.values`).forEach((v, i) => {
          if (!isScalar(v)) {
            this.fail(`${at}.values[${i}]`, "expected a string, number or boolean");
          }
        });
        return;
      case "is":
        this.path(o.term, `${at}.term`);
        this.str(o, "tag", at);
        return;
      case "empty":
        this.path(o.term, `${at}.term`);
        return;
      case "atLeast":
        this.path(o.term, `${at}.term`);
        this.num(o, "n", at);
        return;
      case "within":
      case "member":
        this.path(o.term, `${at}.term`);
        this.path(o.of, `${at}.of`);
        return;
      default:
        this.fail(`${at}.op`, `${JSON.stringify(o.op)} is not an operator`);
    }
  }

  optPred(o: Obj, key: string, at: string) {
    if (o[key] !== undefined) {
      this.pred(o[key], `${at}.${key}`);
    }
  }

  event(value: unknown, at: string) {
    const o = this.obj(value, at);
    if (o === undefined) {
      return;
    }
    if (o.step !== undefined) {
      const step = this.obj(o.step, `${at}.step`);
      if (step !== undefined) {
        if (step.machine !== undefined) {
          this.known(this.machines, step.machine, `${at}.step.machine`, "machine");
        }
        this.str(step, "on", `${at}.step`, true);
        this.bool(step, "restores", `${at}.step`, true);
        this.oneOf(step, "from", `${at}.step`, ["start", "away"], true);
        this.oneOf(step, "to", `${at}.step`, ["start", "away"], true);
      }
    }
    if (o.command !== undefined) {
      this.command(o.command, `${at}.command`);
    }
    this.bool(o, "ran", at, true);
    this.field(o, "refusedOrUntaken", at, (v) => v === true, "true", true);
    if (o.writes !== undefined) {
      this.pathList(o.writes, `${at}.writes`);
    }
    this.optPred(o, "before", at);
    this.optPred(o, "after", at);
  }

  rule(value: unknown, at: string) {
    const o = this.obj(value, at);
    if (o === undefined) {
      return;
    }
    this.str(o, "id", at);
    this.str(o, "why", at);
    const kind = o.kind;
    if (typeof kind === "string" && PLAIN_RULES.includes(kind)) {
      return;
    }
    switch (kind) {
      case "route": {
        const commands = this.obj(o.commands, `${at}.commands`);
        if (commands !== undefined && commands.all === true) {
          if (commands.except !== undefined) {
            this.strings(commands.except, `${at}.commands.except`);
          }
        } else if (commands !== undefined) {
          this.list(commands.ids, `${at}.commands.ids`).forEach((id, i) =>
            this.command(id, `${at}.commands.ids[${i}]`)
          );
        }
        this.strings(o.anyOf, `${at}.anyOf`).forEach((via, i) => {
          if (!VIAS.includes(via)) {
            this.fail(`${at}.anyOf[${i}]`, `${via} is not a way to reach a command`);
          }
        });
        if (o.scope !== undefined) {
          this.scope(o.scope, `${at}.scope`);
        }
        if (o.when !== undefined) {
          this.pred(o.when, `${at}.when`);
        }
        return;
      }
      case "enabled":
        this.command(o.command, `${at}.command`);
        this.pred(o.when, `${at}.when`);
        this.bool(o, "expect", at);
        return;
      case "invariant":
        this.pred(o.holds, `${at}.holds`);
        return;
      case "press-covered":
        this.pred(o.within, `${at}.within`);
        return;
      case "consistent-chords":
      case "consistent-via":
        this.str(o, "protocol", at);
        this.str(o, "action", at);
        return;
      case "min-target":
        this.num(o, "min", at);
        return;
      case "max-controls":
        this.str(o, "role", at);
        this.num(o, "max", at);
        return;
      case "trace":
        this.traceRule(o, at);
        return;
      case "custom":
        this.fail(`${at}.kind`, "a custom rule is code, which the form cannot hold");
        return;
      default:
        this.fail(`${at}.kind`, `${JSON.stringify(kind)} is not a kind of rule`);
    }
  }

  private traceRule(o: Obj, at: string) {
    this.oneOf(o, "each", at, ["machine", "command"], true);
    this.event(o.at, `${at}.at`);
    if (o.keeps !== undefined) {
      const keeps = this.obj(o.keeps, `${at}.keeps`);
      if (keeps !== undefined && keeps.all === true) {
        this.bool(keeps, "exceptWrites", `${at}.keeps`, true);
        this.bool(keeps, "exceptDerived", `${at}.keeps`, true);
        if (keeps.except !== undefined) {
          this.pathList(keeps.except, `${at}.keeps.except`);
        }
      } else if (keeps !== undefined) {
        this.pathList(keeps.terms, `${at}.keeps.terms`);
      }
    }
    if (o.since !== undefined) {
      const since = this.obj(o.since, `${at}.since`);
      if (since !== undefined) {
        this.event(since.event, `${at}.since.event`);
        this.oneOf(since, "state", `${at}.since`, ["before", "after"]);
        if (since.until !== undefined) {
          this.event(since.until, `${at}.since.until`);
        }
      }
    }
    this.optPred(o, "ensures", at);
  }
}

/** Lists what is wrong with the structure of a schema's JSON form. An empty list means none. */
export function schemaProblems(json: Obj): string[] {
  const c = new FormCheck();

  // names first, since every later part refers to them
  c.list(json.kinds, "kinds").forEach((entry, i) => {
    const o = c.obj(entry, `kinds[${i}]`);
    const name = o === undefined ? undefined : c.str(o, "name", `kinds[${i}]`);
    if (o?.parent !== undefined) {
      c.kind(o.parent, `kinds[${i}].parent`);
    }
    c.declare(c.kinds, name, `kinds[${i}].name`, "kind");
  });
  const declareAll = (key: string, field: string, names: Set<string>, what: string) => {
    c.list(json[key], key).forEach((entry, i) => {
      const o = c.obj(entry, `${key}[${i}]`);
      c.declare(
        names,
        o === undefined ? undefined : c.str(o, field, `${key}[${i}]`),
        `${key}[${i}]`,
        what
      );
    });
  };
  declareAll("scopes", "id", c.scopes, "scope");
  declareAll("keymaps", "id", c.keymaps, "keymap");
  declareAll("machines", "id", c.machines, "machine");
  declareAll("commands", "id", c.commands, "command");
  declareAll("chains", "scope", new Set(), "key chain of the scope");
  declareAll("surfaces", "node", new Set(), "surface of the node");
  const terms = c.list(json.terms, "terms").map((entry, i) => {
    const o = c.obj(entry, `terms[${i}]`);
    const path = o === undefined ? undefined : c.str(o, "path", `terms[${i}]`);
    if (path !== undefined && c.paths.has(path)) {
      c.fail(`terms[${i}].path`, `the path ${path} appears twice`);
    }
    if (path !== undefined) {
      c.paths.add(path);
    }
    return o;
  });
  terms.forEach((o, i) => {
    if (o !== undefined) {
      c.type(o.type, `terms[${i}].type`);
      c.bool(o, "fact", `terms[${i}]`);
      c.field(o, "none", `terms[${i}]`, isScalar, "a string, number or boolean", true);
      if (o.instanceOf !== undefined) {
        c.scope(o.instanceOf, `terms[${i}].instanceOf`);
      }
    }
  });
  const commands = c
    .list(json.commands, "commands")
    .map((entry) => (isObj(entry) ? entry : undefined));
  const nodes = c.list(json.nodes, "nodes").map((entry, i) => {
    const o = c.obj(entry, `nodes[${i}]`);
    const id = o === undefined ? undefined : c.obj(o.id, `nodes[${i}].id`);
    if (id !== undefined) {
      // a node in a scope the form does not declare is a problem the model reports itself
      const scope = c.str(id, "scope", `nodes[${i}].id`);
      const kind = c.str(id, "kind", `nodes[${i}].id`, true);
      const subject = c.str(id, "subject", `nodes[${i}].id`);
      if (
        scope !== undefined &&
        subject !== undefined &&
        (kind !== undefined || id.kind === undefined)
      ) {
        const parts = { scope, kind, subject };
        const problem = nodeIdProblem(parts);
        if (problem !== undefined) {
          c.fail(`nodes[${i}].id`, problem);
        }
        c.declare(c.nodes, printNodeId(parts), `nodes[${i}].id`, "node");
      }
    }
    return o;
  });
  // a route may name a family by its pattern, which stands for each of its members
  for (const family of Array.isArray(json.families) ? json.families : []) {
    if (isObj(family) && typeof family.scope === "string" && typeof family.pattern === "string") {
      c.nodes.add(`${family.scope}/${family.pattern}`);
    }
  }

  c.strings(json.declaredKinds, "declaredKinds").forEach((k, i) =>
    c.kind(k, `declaredKinds[${i}]`)
  );
  c.pathList(json.declaredTerms, "declaredTerms");
  c.list(json.bindings, "bindings").forEach((entry, i) => {
    const o = c.obj(entry, `bindings[${i}]`);
    if (o !== undefined) {
      c.path(o.path, `bindings[${i}].path`);
      c.bool(o, "watched", `bindings[${i}]`);
    }
  });
  c.list(json.scopes, "scopes").forEach((entry, i) => {
    const o = c.obj(entry, `scopes[${i}]`);
    if (o !== undefined) {
      c.str(o, "title", `scopes[${i}]`);
      c.oneOf(o, "kind", `scopes[${i}]`, SCOPE_KINDS);
      c.bool(o, "instanced", `scopes[${i}]`, true);
      if (o.parent !== undefined) {
        c.scope(o.parent, `scopes[${i}].parent`);
      }
    }
  });
  commands.forEach((o, i) => {
    const at = `commands[${i}]`;
    if (o !== undefined) {
      c.str(o, "name", at);
      c.optPred(o, "requires", at);
      c.bool(o, "opaque", at);
      c.pathList(o.reads, `${at}.reads`);
      if (o.writes !== undefined) {
        c.pathList(o.writes, `${at}.writes`);
      }
      c.bool(o, "undoable", at, true);
      c.bool(o, "asynchronous", at, true);
      c.str(o, "note", at, true);
    }
  });
  nodes.forEach((o, i) => {
    const at = `nodes[${i}]`;
    if (o !== undefined) {
      c.strings(o.roles, `${at}.roles`);
      if (o.command !== undefined) {
        c.command(o.command, `${at}.command`);
      }
      for (const key of ["subject", "label", "opens", "note"]) {
        c.str(o, key, at, true);
      }
      c.num(o, "size", at, true);
      if (o.writes !== undefined) {
        c.pathList(o.writes, `${at}.writes`);
      }
      if (o.present !== undefined) {
        c.pred(o.present, `${at}.present`);
      }
    }
  });
  c.list(json.routes, "routes").forEach((entry, i) => {
    const at = `routes[${i}]`;
    const o = c.obj(entry, at);
    if (o !== undefined) {
      c.command(o.command, `${at}.command`);
      c.oneOf(o, "via", at, VIAS);
      // what a route names is judged by the model's routeProblems, live or read
      c.str(o, "scope", at);
      c.str(o, "node", at, true);
      c.str(o, "chord", at, true);
      if (o.keymap !== undefined) {
        c.known(c.keymaps, o.keymap, `${at}.keymap`, "keymap");
      }
      if (o.machine !== undefined) {
        c.str(o, "machine", at);
      }
    }
  });
  c.list(json.keymaps, "keymaps").forEach((entry, i) => {
    const at = `keymaps[${i}]`;
    const o = c.obj(entry, at);
    if (o !== undefined) {
      c.optPred(o, "when", at);
      c.list(o.bindings, `${at}.bindings`).forEach((b, j) => {
        const binding = c.obj(b, `${at}.bindings[${j}]`);
        if (binding !== undefined) {
          c.str(binding, "chord", `${at}.bindings[${j}]`);
          c.optPred(binding, "when", `${at}.bindings[${j}]`);
          c.bool(binding, "inert", `${at}.bindings[${j}]`, true);
          if (binding.inert === true && binding.command !== undefined) {
            c.fail(`${at}.bindings[${j}]`, "is inert and names a command");
          }
          if (binding.command !== undefined) {
            c.command(binding.command, `${at}.bindings[${j}].command`);
          }
        }
      });
    }
  });
  c.list(json.chains, "chains").forEach((entry, i) => {
    const o = c.obj(entry, `chains[${i}]`);
    if (o !== undefined) {
      c.scope(o.scope, `chains[${i}].scope`);
      c.list(o.keymaps, `chains[${i}].keymaps`).forEach((id, j) =>
        c.known(c.keymaps, id, `chains[${i}].keymaps[${j}]`, "keymap")
      );
      c.str(o, "handler", `chains[${i}]`, true);
    }
  });
  const fallbacks = c.obj(json.keyFallbacks, "keyFallbacks");
  if (fallbacks !== undefined) {
    if (fallbacks.screenKeymap !== undefined) {
      c.known(c.keymaps, fallbacks.screenKeymap, "keyFallbacks.screenKeymap", "keymap");
    }
    c.bool(fallbacks, "otherEditors", "keyFallbacks");
  }
  c.list(json.machines, "machines").forEach((entry, i) => {
    const at = `machines[${i}]`;
    const o = c.obj(entry, at);
    if (o === undefined) {
      return;
    }
    c.str(o, "initial", at);
    c.optPred(o, "when", at);
    c.list(o.transitions, `${at}.transitions`).forEach((t, j) => {
      const tat = `${at}.transitions[${j}]`;
      const row = c.obj(t, tat);
      if (row !== undefined) {
        c.str(row, "from", tat);
        c.str(row, "on", tat);
        c.str(row, "to", tat);
        c.optPred(row, "when", tat);
        c.str(row, "does", tat, true);
        if (row.command !== undefined) {
          c.command(row.command, `${tat}.command`);
        }
        c.bool(row, "restores", tat, true);
      }
    });
    if (o.writes !== undefined) {
      for (const [handler, paths] of Object.entries(c.obj(o.writes, `${at}.writes`) ?? {})) {
        c.pathList(paths, `${at}.writes.${handler}`);
      }
    }
  });
  c.list(json.surfaces, "surfaces").forEach((entry, i) => {
    const o = c.obj(entry, `surfaces[${i}]`);
    if (o !== undefined) {
      c.node(o.node, `surfaces[${i}].node`);
      c.scope(o.scope, `surfaces[${i}].scope`);
      c.list(o.machines, `surfaces[${i}].machines`).forEach((id, j) =>
        c.known(c.machines, id, `surfaces[${i}].machines[${j}]`, "machine")
      );
      c.num(o, "rawHandlers", `surfaces[${i}]`);
    }
  });
  c.list(json.families, "families").forEach((entry, i) => {
    const at = `families[${i}]`;
    const o = c.obj(entry, at);
    if (o !== undefined) {
      c.scope(o.scope, `${at}.scope`);
      c.str(o, "pattern", at);
      c.strings(o.roles, `${at}.roles`);
      c.path(o.members, `${at}.members`);
      if (o.command !== undefined) {
        c.command(o.command, `${at}.command`);
      }
      c.num(o, "size", at, true);
      if (o.present !== undefined) {
        c.pred(o.present, `${at}.present`);
      }
    }
  });
  c.list(json.implementations, "implementations").forEach((entry, i) => {
    const at = `implementations[${i}]`;
    const o = c.obj(entry, at);
    if (o === undefined) {
      return;
    }
    c.str(o, "protocol", at);
    c.scope(o.scope, `${at}.scope`);
    c.str(o, "as", at, true);
    const args = c.obj(o.args, `${at}.args`);
    if (args?.kind !== undefined) {
      c.kind(args.kind, `${at}.args.kind`);
    }
    if (args?.types !== undefined) {
      for (const [slot, type] of Object.entries(c.obj(args.types, `${at}.args.types`) ?? {})) {
        c.type(type, `${at}.args.types.${slot}`);
      }
    }
    for (const [slot, path] of Object.entries(c.obj(o.state, `${at}.state`) ?? {})) {
      c.path(path, `${at}.state.${slot}`);
    }
    for (const [action, command] of Object.entries(c.obj(o.actions, `${at}.actions`) ?? {})) {
      c.command(command, `${at}.actions.${action}`);
    }
  });
  c.list(json.guarantees, "guarantees").forEach((rule, i) => c.rule(rule, `guarantees[${i}]`));
  c.strings(json.omitted, "omitted");
  c.list(json.waivers, "waivers").forEach((entry, i) => {
    const o = c.obj(entry, `waivers[${i}]`);
    if (o !== undefined) {
      c.str(o, "rule", `waivers[${i}]`);
      c.str(o, "subject", `waivers[${i}]`);
      c.str(o, "why", `waivers[${i}]`);
      if (o.profiles !== undefined) {
        c.strings(o.profiles, `waivers[${i}].profiles`);
      }
    }
  });
  c.list(json.definitions, "definitions").forEach((entry, i) => {
    const o = c.obj(entry, `definitions[${i}]`);
    if (o !== undefined) {
      c.path(o.term, `definitions[${i}].term`);
      c.pred(o.is, `definitions[${i}].is`);
    }
  });
  c.strings(json.hostNotes, "hostNotes");
  if (json.refusalWrites !== undefined) {
    c.pathList(json.refusalWrites, "refusalWrites");
  }
  c.strings(json.problems, "problems");
  if (json.repeatedKeys !== undefined) {
    c.strings(json.repeatedKeys, "repeatedKeys");
  }
  c.list(json.dropped ?? [], "dropped").forEach((entry, i) => {
    const o = c.obj(entry, `dropped[${i}]`);
    if (o !== undefined) {
      c.str(o, "problem", `dropped[${i}]`);
      if (o.concerns !== undefined) {
        c.strings(o.concerns, `dropped[${i}].concerns`);
      }
    }
  });
  c.strings(json.withdrawn, "withdrawn");
  return c.problems;
}
