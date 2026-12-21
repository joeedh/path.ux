import { nodeIdProblem, printNodeId, type NodeIdParts } from "./ids";
import { type ReadSchema } from "./json";
import { isObj, valueShapeProblem, type Obj } from "./json_snapshot_check";
import { machineInstanceScope, nodeInstanceScope } from "./instances";
import { familyMember, type Model } from "./model";
import { gestureStepProblem, inputProblem, takerProblem } from "./trace_forms";

const WAITING = ["tool", "answer", "flush", "timer"];

// the problems of one trace, each prefixed with where it is
class Problems {
  readonly list: string[] = [];
  fail(at: string, message: string) {
    this.list.push(`${at}: ${message}`);
  }
  /** The list at `key` of an object, or an empty one after a problem when it is not a list. */
  listAt(obj: Obj, key: string, at: string, optional = false): readonly unknown[] {
    const value = obj[key];
    if (optional && value === undefined) {
      return [];
    }
    if (!Array.isArray(value)) {
      this.fail(`${at}.${key}`, "expected a list");
      return [];
    }
    return value;
  }
  text(obj: Obj, key: string, at: string, optional = true) {
    const value = obj[key];
    if (!(optional && value === undefined) && typeof value !== "string") {
      this.fail(`${at}.${key}`, "expected text");
    }
  }
}

function nodeText(model: Model, id: unknown): string | { problem: string } {
  if (
    !isObj(id) ||
    typeof id.scope !== "string" ||
    typeof id.subject !== "string" ||
    (id.kind !== undefined && typeof id.kind !== "string")
  ) {
    return { problem: "expected a node id" };
  }
  const parts: NodeIdParts = {
    scope  : id.scope,
    kind   : id.kind as string | undefined,
    subject: id.subject,
  };
  const problem = nodeIdProblem(parts);
  const text = printNodeId(parts);
  const declared =
    model.nodes.has(text) || model.families.some((f) => familyMember(f, text) !== undefined);
  return problem !== undefined
    ? { problem }
    : declared
      ? text
      : { problem: `names the node ${text}, which the model does not declare` };
}

/**
 * Lists what is wrong with one side of a traced input: values as a snapshot's are checked, and
 * answers, pending commands, open scopes, focus, owner, presence and instances against the model. Returns the
 * ids of the instances the state lists.
 */
function stateProblems(p: Problems, schema: ReadSchema, side: unknown, at: string): Set<string> {
  const { model, terms } = schema;
  const ids = new Set<string>();
  if (!isObj(side)) {
    p.fail(at, "expected a state");
    return ids;
  }
  const values = (entries: readonly unknown[], where: string, scope?: string) => {
    const seen = new Set<string>();
    entries.forEach((entry, i) => {
      const here = `${where}[${i}]`;
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
        p.fail(here, "expected a pair of a path and a value");
        return;
      }
      const [path, value] = entry as [string, unknown];
      const term = terms.get(path);
      const shape = valueShapeProblem(value);
      if (seen.has(path)) {
        p.fail(here, `records ${path} a second time`);
      } else if (term === undefined) {
        p.fail(here, `records ${path}, which the model does not declare`);
      } else if (term.fact) {
        p.fail(here, `records ${path}, a fact, which belongs to an input and not to a state`);
      } else if (term.instanceOf !== scope) {
        p.fail(
          here,
          scope === undefined
            ? `records ${path}, which belongs to an instance of ${term.instanceOf}, so its values go in the state's instances`
            : `records ${path} for an instance of ${scope}, and the term does not belong to it`
        );
      } else if (shape !== undefined) {
        p.fail(here, `${path}: ${shape}`);
      }
      seen.add(path);
    });
  };
  const answers = (entries: readonly unknown[], where: string) => {
    const seen = new Set<string>();
    entries.forEach((entry, i) => {
      const here = `${where}[${i}]`;
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
        p.fail(here, "expected a pair of a command and whether it may run");
      } else if (typeof entry[1] !== "boolean") {
        p.fail(here, `expected the answer of ${entry[0] as string} to be true or false`);
      } else if (seen.has(entry[0] as string)) {
        p.fail(here, `records the answer of ${entry[0] as string} a second time`);
      } else if (!model.commands.has(entry[0] as string)) {
        p.fail(here, `records ${entry[0] as string}, which the model does not declare`);
      }
      seen.add(Array.isArray(entry) ? String(entry[0]) : "");
    });
    return seen;
  };
  const presence = (entries: readonly unknown[], where: string, scope?: string) => {
    const seen = new Set<string>();
    entries.forEach((entry, i) => {
      const here = `${where}[${i}]`;
      const text = isObj(entry) ? nodeText(model, entry.id) : { problem: "expected an entry" };
      if (!isObj(entry) || typeof text !== "string") {
        p.fail(here, typeof text === "string" ? "expected an entry" : text.problem);
      } else if (typeof entry.present !== "boolean") {
        p.fail(here, "expected whether the node is present");
      } else if (seen.has(text)) {
        p.fail(here, `records the node ${text} a second time`);
      } else if (nodeInstanceScope(model, text) !== scope) {
        p.fail(
          here,
          scope === undefined
            ? `records the node ${text}, which belongs to an instance, so its presence goes in the state's instances`
            : `records the node ${text} for an instance of ${scope}, and the node is not in it`
        );
      }
      seen.add(typeof text === "string" ? text : "");
    });
  };

  values(p.listAt(side, "values", at), `${at}.values`);
  const answered = answers(p.listAt(side, "enabled", at), `${at}.enabled`);
  p.listAt(side, "pending", at, true).forEach((id, i) => {
    const here = `${at}.pending[${i}]`;
    if (typeof id !== "string" || !model.commands.has(id)) {
      p.fail(here, `names ${JSON.stringify(id)}, which the model does not declare as a command`);
    } else if (answered.has(id)) {
      p.fail(here, `lists ${id} as pending, and the state records its answer`);
    }
  });
  p.listAt(side, "openScopes", at, true).forEach((id, i) => {
    if (typeof id !== "string" || !model.scopes.has(id)) {
      p.fail(
        `${at}.openScopes[${i}]`,
        `names ${JSON.stringify(id)}, which the model does not declare as a scope`
      );
    }
  });
  p.text(side, "focus", at);
  p.text(side, "owner", at);
  if (typeof side.owner === "string" && !model.machines.has(side.owner)) {
    p.fail(`${at}.owner`, `names the machine ${side.owner}, which the model does not declare`);
  }
  presence(p.listAt(side, "present", at, true), `${at}.present`);
  p.listAt(side, "instances", at, true).forEach((record, i) => {
    const here = `${at}.instances[${i}]`;
    if (!isObj(record) || typeof record.id !== "string" || typeof record.scope !== "string") {
      p.fail(here, "expected an id and a scope");
      return;
    }
    if (ids.has(record.id)) {
      p.fail(here, `records the instance ${record.id} a second time`);
    } else if (model.scopes.get(record.scope)?.instanced !== true) {
      p.fail(
        here,
        `names the scope ${record.scope}, which the model does not declare as instanced`
      );
    }
    ids.add(record.id);
    values(p.listAt(record, "values", here), `${here}.values`, record.scope);
    answers(p.listAt(record, "enabled", here, true), `${here}.enabled`);
    presence(p.listAt(record, "present", here, true), `${here}.present`, record.scope);
    p.text(record, "owner", here);
    if (typeof record.owner === "string" && !model.machines.has(record.owner)) {
      p.fail(
        `${here}.owner`,
        `names the machine ${record.owner}, which the model does not declare`
      );
    } else if (
      typeof record.owner === "string" &&
      machineInstanceScope(model, record.owner) !== record.scope
    ) {
      p.fail(
        `${here}.owner`,
        `names the machine ${record.owner}, which no surface of ${record.scope} lists`
      );
    }
  });
  if (
    side.activeInstance !== undefined &&
    (typeof side.activeInstance !== "string" || !ids.has(side.activeInstance))
  ) {
    p.fail(
      `${at}.activeInstance`,
      `names the instance ${JSON.stringify(side.activeInstance)}, which the state does not list`
    );
  }
  return ids;
}

function stepProblem(model: Model, step: unknown): string | undefined {
  if (
    !isObj(step) ||
    typeof step.machine !== "string" ||
    typeof step.from !== "string" ||
    typeof step.on !== "string" ||
    typeof step.to !== "string" ||
    typeof step.row !== "number" ||
    !Number.isInteger(step.row) ||
    (step.surface !== undefined && typeof step.surface !== "string")
  ) {
    return "expected a machine, the states it went from and to, the event and the row";
  }
  const def = model.machines.get(step.machine);
  if (def === undefined) {
    return `names the machine ${step.machine}, which the model does not declare`;
  }
  return step.row >= 0 && step.row < def.transitions.length
    ? undefined
    : `names row ${step.row} of ${step.machine}, which has ${def.transitions.length} rows`;
}

function waitingProblem(model: Model, entry: unknown): string | undefined {
  if (!isObj(entry) || typeof entry.kind !== "string" || !WAITING.includes(entry.kind)) {
    return `expected one of ${WAITING.join(", ")}`;
  }
  if (entry.kind === "tool" || entry.kind === "answer") {
    return typeof entry.command === "string" && model.commands.has(entry.command)
      ? undefined
      : `names ${JSON.stringify(entry.command)}, which the model does not declare as a command`;
  }
  return entry.kind === "timer" && entry.name !== undefined && typeof entry.name !== "string"
    ? "expected the timer's name to be text"
    : undefined;
}

/**
 * Lists what is wrong with a trace's JSON form, read against the model it was recorded from: each
 * state is checked as a snapshot is, and each input's step, facts and instance against the model.
 * Every input states whether it had settled, and one that had not names what it waited on. An
 * empty list means none.
 */
export function traceProblems(json: unknown, schema: ReadSchema): string[] {
  const p = new Problems();
  if (!isObj(json)) {
    return ["the trace is not an object"];
  }
  const { model, terms } = schema;
  // each state of the table is checked once, and a side that gives its index reads its result
  const table = p
    .listAt(json, "states", "trace", true)
    .map((state, i) => stateProblems(p, schema, state, `states[${i}]`));
  const sideProblems = (side: unknown, at: string): Set<string> => {
    if (typeof side !== "number") {
      return stateProblems(p, schema, side, at);
    }
    if (!Number.isInteger(side) || side < 0 || side >= table.length) {
      p.fail(
        at,
        `gives the state ${side}, and the trace's states table holds ${table.length} state(s)`
      );
      return new Set();
    }
    return table[side];
  };
  p.listAt(json, "events", "trace").forEach((event, i) => {
    const at = `events[${i}]`;
    if (!isObj(event)) {
      p.fail(at, "expected an input");
      return;
    }
    p.text(event, "input", at, false);
    const spelled =
      typeof event.input === "string"
        ? (inputProblem(event.input) ??
          gestureStepProblem(event.input, isObj(event.step) ? event.step : undefined))
        : undefined;
    if (spelled !== undefined) {
      p.fail(`${at}.input`, spelled);
    }
    p.text(event, "takenBy", at, false);
    const taker =
      typeof event.takenBy === "string" ? takerProblem(model, event.takenBy) : undefined;
    if (taker !== undefined) {
      p.fail(`${at}.takenBy`, taker);
    }
    p.text(event, "scope", at);
    p.text(event, "instance", at);
    p.text(event, "refusal", at);
    const own = Array.isArray(event.waitingOn)
      ? event.waitingOn.some(
          (w: unknown) => isObj(w) && w.kind === "tool" && w.command === event.command
        )
      : false;
    if (event.refusal !== undefined && event.ran === false && own) {
      p.fail(
        `${at}.refusal`,
        `records a refusal while the input's own tool ${String(event.command)} was still running; a tool that started has not refused`
      );
    }
    if (typeof event.scope === "string" && !model.scopes.has(event.scope)) {
      p.fail(`${at}.scope`, `names the scope ${event.scope}, which the model does not declare`);
    }
    if (typeof event.command === "string" && !model.commands.has(event.command)) {
      p.fail(`${at}.command`, `names ${event.command}, which the model does not declare`);
    } else if (event.command !== undefined && typeof event.command !== "string") {
      p.fail(`${at}.command`, "expected text");
    }
    if (typeof event.ran !== "boolean") {
      p.fail(`${at}.ran`, "expected true or false");
    }
    const step = event.step === undefined ? undefined : stepProblem(model, event.step);
    if (step !== undefined) {
      p.fail(`${at}.step`, step);
    }
    p.listAt(event, "facts", at, true).forEach((entry, j) => {
      const here = `${at}.facts[${j}]`;
      const path = Array.isArray(entry) && entry.length === 2 ? entry[0] : undefined;
      const term = typeof path === "string" ? terms.get(path) : undefined;
      if (typeof path !== "string") {
        p.fail(here, "expected a pair of a path and a value");
      } else if (term?.fact !== true) {
        p.fail(here, `records ${path}, which the model does not declare as a fact`);
      } else if (valueShapeProblem((entry as unknown[])[1]) !== undefined) {
        p.fail(here, `${path}: ${valueShapeProblem((entry as unknown[])[1])!}`);
      }
    });
    const before = sideProblems(event.before, `${at}.before`);
    const after = sideProblems(event.after, `${at}.after`);
    // a notification about an instance term names the instance after an @
    const notifiedProblem = (path: string): string | undefined => {
      const mark = path.lastIndexOf("@");
      const term = terms.get(mark < 0 ? path : path.slice(0, mark));
      if (term === undefined) {
        return "undeclared";
      }
      if (mark < 0) {
        return undefined;
      }
      const id = path.slice(mark + 1);
      return term.instanceOf === undefined
        ? `but ${term.path} has one value, not one for each instance`
        : before.has(id) || after.has(id)
          ? undefined
          : `and neither state of the input lists the instance ${JSON.stringify(id)}`;
    };
    if (
      typeof event.instance === "string" &&
      !before.has(event.instance) &&
      !after.has(event.instance)
    ) {
      p.fail(
        `${at}.instance`,
        `names the instance ${event.instance}, which neither of its states lists`
      );
    }
    p.listAt(event, "notified", at).forEach((path, j) => {
      const problem = typeof path === "string" ? notifiedProblem(path) : undefined;
      if (typeof path !== "string" || problem === "undeclared") {
        p.fail(
          `${at}.notified[${j}]`,
          `names ${JSON.stringify(path)}, which the model does not declare`
        );
      } else if (problem !== undefined) {
        p.fail(`${at}.notified[${j}]`, `names ${JSON.stringify(path)}, ${problem}`);
      }
    });
    // a trace's JSON form says of every input whether it settled, and absence is not settling
    const waiting = p.listAt(event, "waitingOn", at, true);
    if (typeof event.settled !== "boolean") {
      p.fail(
        `${at}.settled`,
        "expected whether the input had settled, which the form states on every input"
      );
    } else if (event.settled && event.waitingOn !== undefined) {
      p.fail(`${at}.waitingOn`, "names what a settled input waited on");
    } else if (!event.settled && event.waitingOn === undefined) {
      p.fail(
        `${at}.waitingOn`,
        "expected a list of what the input that had not settled was waiting on, empty where the host does not know"
      );
    }
    waiting.forEach((entry, j) => {
      const problem = waitingProblem(model, entry);
      if (problem !== undefined) {
        p.fail(`${at}.waitingOn[${j}]`, problem);
      }
    });
  });
  return p.list;
}
