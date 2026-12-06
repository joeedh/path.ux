import { nodeIdProblem, printNodeId } from "./ids";
import { type ReadSchema } from "./json";
import { nodeInstanceScope } from "./instances";
import { familyMember } from "./model";

export type Obj = Readonly<Record<string, unknown>>;

/** Whether a parsed JSON value is an object other than a list. */
export function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** How deep a recorded value may nest; a deeper one is refused rather than read. */
export const MAX_VALUE_DEPTH = 1000;

/** Tells what is wrong with the shape of a recorded value, or undefined when nothing is. */
export function valueShapeProblem(value: unknown, depth = 0): string | undefined {
  if (depth > MAX_VALUE_DEPTH) {
    return `the value nests deeper than ${MAX_VALUE_DEPTH} levels`;
  }
  if (value === null || ["string", "boolean", "number"].includes(typeof value)) {
    return undefined;
  }
  if (!isObj(value) || Object.keys(value).length !== 1) {
    return `${JSON.stringify(value)} is not a recorded value`;
  }
  const [[key, inner]] = Object.entries(value);
  const each = (items: readonly unknown[]) => {
    for (const item of items) {
      const problem = valueShapeProblem(item, depth + 1);
      if (problem !== undefined) {
        return problem;
      }
    }
    return undefined;
  };
  switch (key) {
    case "unset":
      return inner === true ? undefined : "unset must be true";
    case "number":
      return ["NaN", "Infinity", "-Infinity"].includes(inner as string)
        ? undefined
        : `${JSON.stringify(inner)} is not a number JSON cannot write`;
    case "set":
    case "list":
      return Array.isArray(inner) ? each(inner) : `${key} must be a list`;
    case "record":
      return isObj(inner) ? each(Object.values(inner)) : "record must be an object";
    default:
      return `${key} is not a kind of recorded value`;
  }
}

/**
 * Lists what is wrong with a snapshot's JSON form, read against the model it was taken from: a
 * path recorded twice or not declared, a value for a fact, a value no JSON form writes, and a
 * node, command or scope the model does not declare. A value outside its declared type is read,
 * and left to the valid-state rule. An empty list means none.
 */
export function snapshotProblems(json: unknown, schema: ReadSchema): string[] {
  const problems: string[] = [];
  const fail = (at: string, message: string) => problems.push(`${at}: ${message}`);
  if (!isObj(json)) {
    return ["the snapshot is not an object"];
  }
  const list = (key: string): readonly unknown[] => {
    const value = json[key];
    if (!Array.isArray(value)) {
      fail(key, "expected a list");
      return [];
    }
    return value;
  };
  const { model, terms } = schema;

  // the values of the snapshot, or of one of its instances, which holds only its scope's terms
  const values = (entries: readonly unknown[], where: string, scope?: string) => {
    const seen = new Set<string>();
    entries.forEach((entry, i) => {
      const at = `${where}[${i}]`;
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
        fail(at, "expected a pair of a path and a value");
        return;
      }
      const [path, value] = entry as [string, unknown];
      const term = terms.get(path);
      if (seen.has(path)) {
        fail(at, `records ${path} a second time`);
      } else if (term === undefined) {
        fail(at, `records ${path}, which the model does not declare`);
      } else if (term.fact) {
        fail(
          at,
          `records ${path}, a fact, which a host computes for an input and a snapshot does not hold`
        );
      } else if (scope !== undefined && term.instanceOf !== scope) {
        fail(at, `records ${path} for an instance of ${scope}, and the term does not belong to it`);
      } else {
        // a value outside its type is evidence, which valid-state reports
        const shape = valueShapeProblem(value);
        if (shape !== undefined) {
          fail(at, `${path}: ${shape}`);
        }
      }
      seen.add(path);
    });
  };
  values(list("values"), "values");

  // each instance names an instanced scope, once, and holds the values of that scope's terms
  const instances = new Map<string, string>();
  const records = json.instances === undefined ? [] : list("instances");
  records.forEach((entry, i) => {
    const at = `instances[${i}]`;
    if (!isObj(entry) || typeof entry.id !== "string" || typeof entry.scope !== "string") {
      fail(at, "expected an id and a scope");
      return;
    }
    if (instances.has(entry.id)) {
      fail(at, `records the instance ${entry.id} a second time`);
    } else if (model.scopes.get(entry.scope)?.instanced !== true) {
      fail(at, `names the scope ${entry.scope}, which the model does not declare as instanced`);
    }
    instances.set(entry.id, entry.scope);
    values(Array.isArray(entry.values) ? entry.values : [], `${at}.values`, entry.scope);
    if (!Array.isArray(entry.values)) {
      fail(`${at}.values`, "expected a list");
    }
    if (entry.openScopes !== undefined && !Array.isArray(entry.openScopes)) {
      fail(`${at}.openScopes`, "expected a list");
    }
    (Array.isArray(entry.openScopes) ? entry.openScopes : []).forEach((scope: unknown, j) => {
      if (typeof scope !== "string" || !model.ancestry(scope).some((s) => s.id === entry.scope)) {
        fail(
          `${at}.openScopes[${j}]`,
          `names ${JSON.stringify(scope)}, which is not a scope of ${entry.scope}`
        );
      }
    });
  });
  // a record that names an instance names one the snapshot lists
  const instanceProblem = (entry: Obj): string | undefined =>
    entry.instance === undefined
      ? undefined
      : typeof entry.instance !== "string"
        ? "expected an instance to be named by its id"
        : instances.has(entry.instance)
          ? undefined
          : `names the instance ${entry.instance}, which the snapshot does not list`;

  const commands = new Set<string>();
  list("commands").forEach((entry, i) => {
    const at = `commands[${i}]`;
    const key = isObj(entry) ? `${String(entry.instance)}|${String(entry.id)}` : "";
    if (!isObj(entry) || typeof entry.id !== "string" || typeof entry.enabled !== "boolean") {
      fail(at, "expected an id and whether it is enabled");
    } else if (instanceProblem(entry) !== undefined) {
      fail(at, instanceProblem(entry)!);
    } else if (commands.has(key)) {
      fail(at, `records the command ${entry.id} a second time`);
    } else if (!model.commands.has(entry.id)) {
      fail(at, `records the command ${entry.id}, which the model does not declare`);
    } else if (entry.refusal !== undefined && typeof entry.refusal !== "string") {
      fail(at, "expected a refusal to be text");
    } else if (entry.pending !== undefined && typeof entry.pending !== "boolean") {
      fail(at, "expected pending to be true or false");
    } else if (entry.pending === true && entry.refusal !== undefined) {
      fail(at, "is pending and refused at once, but a pending command has no answer yet");
    }
    if (isObj(entry) && typeof entry.id === "string") {
      commands.add(key);
    }
  });

  const nodes = new Set<string>();
  list("nodes").forEach((entry, i) => {
    const at = `nodes[${i}]`;
    const id = isObj(entry) ? entry.id : undefined;
    if (
      !isObj(entry) ||
      !isObj(id) ||
      typeof id.scope !== "string" ||
      typeof id.subject !== "string" ||
      (id.kind !== undefined && typeof id.kind !== "string") ||
      typeof entry.present !== "boolean" ||
      typeof entry.enabled !== "boolean"
    ) {
      fail(at, "expected an id, whether the node is present, and whether it is enabled");
      return;
    }
    const parts = { scope: id.scope, kind: id.kind as string | undefined, subject: id.subject };
    const text = printNodeId(parts);
    const declared =
      model.nodes.has(text) || model.families.some((f) => familyMember(f, text) !== undefined);
    const problem = nodeIdProblem(parts);
    const key = `${String(entry.instance)}|${text}`;
    const owner = typeof entry.instance === "string" ? instances.get(entry.instance) : undefined;
    if (problem !== undefined) {
      fail(at, problem);
    } else if (instanceProblem(entry) !== undefined) {
      fail(at, instanceProblem(entry)!);
    } else if (nodes.has(key)) {
      fail(at, `records the node ${text} a second time`);
    } else if (!declared) {
      fail(at, `records the node ${text}, which the model does not declare`);
    } else if (owner !== undefined && nodeInstanceScope(model, text) !== owner) {
      fail(at, `records the node ${text} for an instance of ${owner}, and the node is not in it`);
    }
    nodes.add(key);
  });

  list("openScopes").forEach((scope, i) => {
    if (typeof scope !== "string" || !model.scopes.has(scope)) {
      fail(
        `openScopes[${i}]`,
        `names the scope ${JSON.stringify(scope)}, which the model does not declare`
      );
    }
  });
  if (
    json.activeScope !== undefined &&
    (typeof json.activeScope !== "string" || !model.scopes.has(json.activeScope))
  ) {
    fail(
      "activeScope",
      `names the scope ${JSON.stringify(json.activeScope)}, which the model does not declare`
    );
  }
  if (
    json.activeInstance !== undefined &&
    (typeof json.activeInstance !== "string" || !instances.has(json.activeInstance))
  ) {
    fail(
      "activeInstance",
      `names the instance ${JSON.stringify(json.activeInstance)}, which the snapshot does not list`
    );
  }
  return problems;
}
