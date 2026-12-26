import { type Model } from "../uxmodel/model";
import { type Pred, type Term } from "../uxmodel/predicate";
import { type StateType } from "../uxmodel/types";
import { classPathOf } from "./commands";
import { type DeclarationCheck } from "./declare";
import { libraryToolSorts } from "./library_declarations";
import { pathPreds } from "./path_preds";
import { record, type SideTables } from "./side";
import { type CommandFacts, type Declarations } from "./types";

// the commands of the model, with when each may run, and the protocols the caller claims

/** What `addCommands` reads of the app. */
export interface CommandSource {
  /** What the registry holds about a command. */
  readonly facts: (id: string) => CommandFacts;
  /** The class path of every tool the api's registries hold. */
  readonly registered: readonly string[];
}

/**
 * The closed precondition the caller declares for a command, or why there is none. A command
 * whose tool has a `canRun` and no declaration is an issue; a precondition for a tool with no
 * `canRun` fails the read, since the tool then runs in every state.
 */
function availabilityOf(
  id: string,
  facts: CommandFacts,
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  check: DeclarationCheck,
  side: SideTables
): { requires?: Pred; opaque: boolean; reads?: Term[] } {
  const declared = decl.availability?.[id];
  const hasCanRun = facts.hasCanRun ?? false;
  if (declared?.requires === undefined && declared?.opaque === undefined) {
    if (hasCanRun) {
      side.issues.push(
        `the command ${id} has a canRun, and neither a requires nor a reason it is opaque`
      );
    }
    return { opaque: hasCanRun };
  }
  if (!hasCanRun) {
    check.fail(`the command ${id} declares when it may run, and its tool has no canRun`);
  }
  if (declared.requires !== undefined) {
    record(side, `requires:${id}`, "declared", facts.classPath);
    return {
      requires: declared.requires(pathPreds(terms, check, `the requires of ${id}`)),
      opaque  : false,
    };
  }
  side.opaque[id] = declared.opaque;
  const reads = (declared.reads ?? []).flatMap((path) => {
    const term = terms.get(path);
    if (term === undefined) {
      check.fail(`the opaque command ${id} reads ${path}, which is not a term`);
      return [];
    }
    return [term];
  });
  return { opaque: true, reads };
}

/** The terms a command declares it may change, and what it changes that no term holds. */
function writesOf(
  id: string,
  classPath: string,
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  check: DeclarationCheck,
  side: SideTables
): { writes?: Term[]; note?: string } {
  const declared = decl.availability?.[id];
  if (declared?.writes === undefined) {
    if (declared?.outside !== undefined) {
      check.fail(`the command ${id} says what it changes outside every term, and no writes`);
    }
    return {};
  }
  const writes = declared.writes.flatMap((path) => {
    const term = terms.get(path);
    if (term === undefined) {
      check.fail(`the command ${id} writes ${path}, which is not a term`);
      return [];
    }
    return [term];
  });
  record(side, `writes:${id}`, "declared", classPath);
  return {
    writes,
    ...(declared.outside === undefined ? {} : { note: `also changes ${declared.outside}` }),
  };
}

/**
 * Adds a command for every id a route names. A registered tool no route names stays out of the
 * model; the caller sorts each one by why it has no route, and an unsorted one is an issue.
 */
export function addCommands(
  read: CommandSource,
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
) {
  const later = new Map((decl.finishesLater ?? []).map((d) => [d.tool, d.why]));
  for (const [tool, why] of later) {
    if (!read.registered.includes(tool)) {
      check.fail(`the tool ${tool} is declared to finish later, and no registry holds it`);
    }
    side.finishesLater[tool] = why;
  }
  const ids = [...new Set(model.routes.map((route) => route.command))];
  for (const id of Object.keys(decl.availability ?? {})) {
    if (!ids.includes(id)) {
      check.fail(`the command ${id} declares when it may run, and no route names it`);
    }
  }
  for (const id of ids) {
    const found = read.facts(id);
    // absent means unknown: only an async exec or the caller's declaration says it finishes later
    const facts = later.has(found.classPath) ? { ...found, asynchronous: true } : found;
    side.commandFacts[id] = facts;
    if (!facts.registered) {
      side.issues.push(`the command ${id} has a route, and no registry holds ${facts.classPath}`);
    }
    const { requires, opaque, reads } = availabilityOf(id, facts, decl, terms, check, side);
    model.addCommand({
      id,
      name: facts.name ?? id,
      opaque,
      reads: reads ?? [],
      ...(requires === undefined ? {} : { requires }),
      ...writesOf(id, facts.classPath, decl, terms, check, side),
      ...(facts.undoable === undefined ? {} : { undoable: facts.undoable }),
      ...(facts.asynchronous === undefined ? {} : { asynchronous: facts.asynchronous }),
    });
    record(side, `command:${id}`, "registry", facts.classPath);
  }

  const reached = new Set(ids.map(classPathOf));
  // the caller's sorts are checked; the library's apply only to a tool the caller left unsorted
  const declared = new Map((decl.toolSorts ?? []).map((s) => [s.tool, s]));
  const sorts = new Map([...libraryToolSorts.map((s) => [s.tool, s] as const), ...declared]);
  for (const sort of declared.values()) {
    if (!read.registered.includes(sort.tool)) {
      check.fail(`the tool ${sort.tool} is sorted as ${sort.sort}, and no registry holds it`);
    } else if (reached.has(sort.tool)) {
      side.issues.push(`the tool ${sort.tool} is sorted as ${sort.sort}, and a route names it`);
    }
  }
  for (const tool of read.registered.filter((path) => !reached.has(path)).sort()) {
    const sort = sorts.get(tool);
    side.unrouted.push(sort === undefined ? { tool } : { tool, sort: sort.sort, why: sort.why });
    if (sort === undefined) {
      side.issues.push(`the tool ${tool} is registered, no route names it, and no sort says why`);
    }
  }
  const viaWidgets = Object.values(side.writeMode).some((mode) => mode.runs === "app.prop_set");
  if (viaWidgets && sorts.get("app.prop_set")?.sort !== "run by bound widgets") {
    side.issues.push(
      "bound widgets run app.prop_set, and it is not sorted as run by bound widgets"
    );
  }
}

/**
 * Adds the protocol claims the caller declares, after the commands. Each scope, kind, term and
 * command a claim names must be in the model. Whether the claim is right is the checker's
 * question, not the adapter's.
 */
export function addClaims(
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
) {
  for (const claim of decl.claims ?? []) {
    const name = `the claim of ${claim.protocol.name} in ${claim.scope}`;
    const term = (path: string) => {
      const found = terms.get(path);
      if (found === undefined) {
        check.fail(`${name} names ${path}, which is no term of the model`);
      }
      return found;
    };
    if (!model.scopes.has(claim.scope)) {
      check.fail(`${name} names a scope the app does not have`);
    }
    const kind = claim.kind === undefined ? undefined : model.kinds.get(claim.kind);
    if (claim.kind !== undefined && kind === undefined) {
      check.fail(`${name} names the kind ${claim.kind}, which no kind declares`);
    }
    for (const [action, command] of Object.entries(claim.actions)) {
      if (!model.commands.has(command)) {
        check.fail(`${name} binds ${action} to ${command}, which is no command of the model`);
      }
    }
    const state: Record<string, Term> = {};
    for (const [slot, path] of Object.entries(claim.state)) {
      const found = term(path);
      if (found !== undefined) {
        state[slot] = found;
      }
    }
    const types: Record<string, StateType> = {};
    for (const [slot, path] of Object.entries(claim.types ?? {})) {
      const found = term(path);
      if (found !== undefined) {
        types[slot] = found.type;
      }
    }
    model.implement({
      protocol: claim.protocol,
      scope   : claim.scope,
      ...(claim.as === undefined ? {} : { as: claim.as }),
      args: {
        ...(kind === undefined ? {} : { kind }),
        ...(claim.types === undefined ? {} : { types }),
      },
      state,
      actions: { ...claim.actions },
    });
    side.claims.push({
      protocol: claim.protocol.name,
      scope   : claim.scope,
      ...(claim.as === undefined ? {} : { as: claim.as }),
      why: claim.why,
    });
    const as = claim.as === undefined ? "" : `#${claim.as}`;
    record(side, `claim:${claim.protocol.name}@${claim.scope}${as}`, "declared", claim.why);
  }
}
