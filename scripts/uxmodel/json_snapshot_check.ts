import { nodeIdProblem, printNodeId } from "./ids";
import { type ReadSchema } from "./json";
import { familyMember } from "./model";

type Obj = Readonly<Record<string, unknown>>;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Tells what is wrong with the shape of a recorded value, or undefined when nothing is. */
function valueShapeProblem(value: unknown): string | undefined {
  if (value === null || ["string", "boolean", "number"].includes(typeof value)) {
    return undefined;
  }
  if (!isObj(value) || Object.keys(value).length !== 1) {
    return `${JSON.stringify(value)} is not a recorded value`;
  }
  const [[key, inner]] = Object.entries(value);
  switch (key) {
    case "unset":
      return inner === true ? undefined : "unset must be true";
    case "number":
      return ["NaN", "Infinity", "-Infinity"].includes(inner as string)
        ? undefined
        : `${JSON.stringify(inner)} is not a number JSON cannot write`;
    case "set":
    case "list":
      return Array.isArray(inner)
        ? inner.map(valueShapeProblem).find((problem) => problem !== undefined)
        : `${key} must be a list`;
    case "record":
      return isObj(inner)
        ? Object.values(inner)
            .map(valueShapeProblem)
            .find((problem) => problem !== undefined)
        : "record must be an object";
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

  const seen = new Set<string>();
  list("values").forEach((entry, i) => {
    const at = `values[${i}]`;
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
    } else {
      // a value outside its type is evidence, which valid-state reports
      const shape = valueShapeProblem(value);
      if (shape !== undefined) {
        fail(at, `${path}: ${shape}`);
      }
    }
    seen.add(path);
  });

  const commands = new Set<string>();
  list("commands").forEach((entry, i) => {
    const at = `commands[${i}]`;
    if (!isObj(entry) || typeof entry.id !== "string" || typeof entry.enabled !== "boolean") {
      fail(at, "expected an id and whether it is enabled");
    } else if (commands.has(entry.id)) {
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
      commands.add(entry.id);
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
    if (problem !== undefined) {
      fail(at, problem);
    } else if (nodes.has(text)) {
      fail(at, `records the node ${text} a second time`);
    } else if (!declared) {
      fail(at, `records the node ${text}, which the model does not declare`);
    }
    nodes.add(text);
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
  return problems;
}
