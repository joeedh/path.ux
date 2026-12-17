import { machine, type TransitionDef } from "../uxmodel/machine";
import { nodeId, type Model } from "../uxmodel/model";
import { fact, type Term } from "../uxmodel/predicate";
import { bool, enumOf } from "../uxmodel/types";
import { type DeclarationCheck } from "./declare";
import { pathPreds } from "./path_preds";
import { addRoute, record, type SideTables } from "./side";
import { type CommandFacts, type Declarations, type StateRead } from "./types";

// the machines, facts and surfaces an app declares, checked against what the app has: a scope
// it does not show, a fact not declared or a command no registry holds fails the build

/** The key a surface's selector count has in an area's read. */
export function surfaceMatchKey(surface: { scope: string; key: string }): string {
  return `${surface.scope}/${surface.key}`;
}

function factTerms(decl: Declarations, check: DeclarationCheck): Map<string, Term> {
  const out = new Map<string, Term>();
  for (const f of decl.facts ?? []) {
    if (out.has(f.name)) {
      check.fail(`the fact ${f.name} is declared twice`);
      continue;
    }
    if (f.values !== "bool" && f.typeName === undefined) {
      check.fail(`the fact ${f.name} has named values and no typeName`);
    }
    const type = f.values === "bool" ? bool : enumOf(f.typeName ?? f.name, ...f.values);
    out.set(f.name, fact(f.name, type));
  }
  return out;
}

/**
 * Adds the declared machines, with a gesture route for each row that runs a command, and the
 * declared surfaces with their nodes. Runs before the commands are added, which come from routes.
 */
export function addMachines(
  read: { states: readonly StateRead[]; facts: (id: string) => CommandFacts },
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
) {
  const facts = factTerms(decl, check);
  const surfaces = decl.surfaces ?? [];
  const placed = new Set(surfaces.flatMap((surface) => surface.machines));

  for (const m of decl.machines ?? []) {
    const owner = `the machine ${m.id}`;
    const p = pathPreds(terms, check, owner);
    const factOf = (name: string): Term => {
      const found = facts.get(name);
      if (found === undefined) {
        check.fail(`${owner} reads the fact ${name}, which is not declared`);
        return fact(name, bool);
      }
      return found;
    };
    const transitions: readonly TransitionDef[] = m.transitions(p, factOf);
    const writes = Object.fromEntries(
      Object.entries(m.writes ?? {}).map(([handler, paths]) => [
        handler,
        paths.flatMap((path) => {
          const term = terms.get(path);
          if (term === undefined) {
            check.fail(`${owner}'s handler ${handler} writes ${path}, which is not a term`);
            return [];
          }
          return [term];
        }),
      ])
    );
    model.addMachine(machine(m.id, m.initial, transitions, m.live?.(p), writes));
    record(side, `machine:${m.id}`, "declared", owner);
    for (const why of m.unreadable ?? []) {
      side.unreadable.push({ where: owner, why });
    }
    if (!placed.has(m.id)) {
      check.fail(`${owner} is declared, and no surface runs it`);
    }
    for (const t of transitions) {
      if (t.command !== undefined && !read.facts(t.command).registered) {
        check.fail(`${owner} has a row that runs ${t.command}, which no registry holds`);
      }
    }
  }

  const declared = new Set((decl.machines ?? []).map((m) => m.id));
  for (const surface of surfaces) {
    const node = nodeId(surface);
    if (!model.scopes.has(surface.scope)) {
      check.fail(
        `the surface ${node} is in the scope ${surface.scope}, which the app does not show`
      );
      continue;
    }
    for (const id of surface.machines.filter((id) => !declared.has(id))) {
      check.fail(`the surface ${node} runs the machine ${id}, which is not declared`);
    }
    const counts = read.states.flatMap((s) =>
      s.areas
        .filter((area) => area.scope === surface.scope)
        .map((area) => area.familyMatches[surfaceMatchKey(surface)] ?? 0)
    );
    if (counts.every((n) => n === 0)) {
      check.fail(`the surface ${node} selects ${surface.selector}, which matched nothing`);
    } else if (counts.some((n) => n > 1)) {
      check.fail(
        `the surface ${node} selects ${surface.selector}, which matched twice in one area`
      );
    }
    model.addNode({ scope: surface.scope, key: surface.key, roles: ["pointer-surface"] });
    record(side, `node:${node}`, "declared", surface.why);
    model.setSurface({
      node,
      scope      : surface.scope,
      machines   : [...surface.machines],
      rawHandlers: surface.rawHandlers,
    });
    for (const id of surface.machines) {
      const def = model.machines.get(id);
      for (const t of def?.transitions ?? []) {
        if (t.command !== undefined) {
          addRoute(
            model,
            side,
            { command: t.command, via: "gesture", scope: surface.scope, node, machine: id },
            { from: "declared", where: `${id}: ${t.from} --${t.on}--> ${t.to}` }
          );
        }
      }
    }
  }
}
