// An interpreter of machines on one surface, written from the mock host's dispatch and sharing
// nothing with the path analysis but the model's data types and the predicate evaluator. A key
// nothing holds goes to one keymap, and a command it runs starts a machine on a command: row
import { always, evalPred, type Pred, type Term } from "../../../scripts/uxmodel/predicate";
import { type MachineDef } from "../../../scripts/uxmodel/machine";

/** Two booleans and a set over three elements, `a` and two others, as a bit mask. */
export interface Vals {
  readonly x: boolean;
  readonly y: boolean;
  readonly s: number;
}

export interface Terms {
  readonly x: Term;
  readonly y: Term;
  readonly s: Term;
  /** Derived: x and y. */
  readonly z: Term;
  /** Derived from z and from s: z or s contains `a`. */
  readonly w: Term;
  /** The one pointer fact. */
  readonly b: Term;
}

/** Gives a handler's or a command's effect: every state it may leave. */
export type Effect = (v: Vals) => Vals[];

/** One keymap: the command each key event runs, while `when` holds. */
export interface Keymap {
  readonly when?: Pred;
  readonly bindings: ReadonlyMap<string, string>;
}

export interface World {
  readonly terms: Terms;
  readonly machines: readonly MachineDef[];
  readonly keymap?: Keymap;
  readonly requires: ReadonlyMap<string, Pred>;
  readonly handler: (machine: string, name: string) => Effect;
  readonly command: (name: string) => Effect;
}

export const ALL_VALS: Vals[] = [false, true].flatMap((x) =>
  [false, true].flatMap((y) => [0, 1, 2, 3, 4, 5, 6, 7].map((s) => ({ x, y, s })))
);

export function setOf(mask: number): Set<string> {
  const out = new Set<string>();
  if (mask & 1) {
    out.add("a");
  }
  if (mask & 2) {
    out.add("o1");
  }
  if (mask & 4) {
    out.add("o2");
  }
  return out;
}

export function envOf(terms: Terms, v: Vals, b: boolean) {
  return (term: Term): unknown => {
    switch (term) {
      case terms.x:
        return v.x;
      case terms.y:
        return v.y;
      case terms.s:
        return setOf(v.s);
      case terms.z:
        return v.x && v.y;
      case terms.w:
        return (v.x && v.y) || (v.s & 1) === 1;
      case terms.b:
        return b;
      default:
        return undefined;
    }
  };
}

/** The base terms a declared write may change; undefined declares nothing and may change all. */
export function freeOf(terms: Terms, writes: readonly Term[] | undefined): Set<"x" | "y" | "s"> {
  const out = new Set<"x" | "y" | "s">();
  for (const t of writes ?? [terms.x, terms.y, terms.s]) {
    if (t === terms.x || t === terms.z || t === terms.w) {
      out.add("x");
    }
    if (t === terms.y || t === terms.z || t === terms.w) {
      out.add("y");
    }
    if (t === terms.s || t === terms.w) {
      out.add("s");
    }
  }
  return out;
}

export function looseWrite(free: Set<"x" | "y" | "s">): Effect {
  return (v) =>
    ALL_VALS.filter(
      (n) =>
        (free.has("x") || n.x === v.x) &&
        (free.has("y") || n.y === v.y) &&
        (free.has("s") || n.s === v.s)
    );
}

/** One deterministic way to write: keep, set, clear or flip each free term. */
export function strictWrite(free: Set<"x" | "y" | "s">, how: number): Effect {
  const bit = (old: boolean) => [old, true, false, !old][how];
  const set = (old: number) => [old, 0, 1, old ^ 1][how];
  return (v) => [
    {
      x: free.has("x") ? bit(v.x) : v.x,
      y: free.has("y") ? bit(v.y) : v.y,
      s: free.has("s") ? set(v.s) : v.s,
    },
  ];
}

interface Config {
  readonly at: readonly string[];
  readonly v: Vals;
  /** The fact of the last pointer event, which a key sent during a gesture sees. */
  readonly lastB: boolean;
}

const keyOf = (c: Config) => `${c.at.join(",")}|${+c.v.x}${+c.v.y}${c.v.s}|${+c.lastB}`;

export interface Run {
  /** `machine#row` for every row that fired. */
  readonly fired: Set<string>;
  /** `machine#row` for every row that fired while its command refused. */
  readonly refused: Set<string>;
  /** `machine#state` for every state some machine was in. */
  readonly reached: Set<string>;
  /** For each machine, the states from which some reachable configuration cannot get back. */
  readonly stuck: Map<string, Set<string>>;
  /** For each machine, the states from which some reachable configuration does get back. */
  readonly returns: Map<string, Set<string>>;
}

const POINTER = ["press", "release", "move"];

/** Explores every configuration from every start state, every event and every fact value. */
export function explore(world: World, keys: readonly string[]): Run {
  const { machines, terms } = world;
  const fired = new Set<string>();
  const refused = new Set<string>();
  const reached = new Set<string>();
  const seen = new Map<string, Config>();
  const edges = new Map<string, Set<string>>();
  const queue: Config[] = [];
  for (const v of ALL_VALS) {
    for (const lastB of [false, true]) {
      queue.push({ at: machines.map((m) => m.initial), v, lastB });
    }
  }
  const step = (c: Config, on: string, b: boolean, pointer: boolean): Config[] => {
    const lastB = pointer ? b : c.lastB;
    const env = envOf(terms, c.v, b);
    const owner = c.at.findIndex((state, i) => state !== machines[i].initial);
    const candidates =
      owner >= 0
        ? [owner]
        : pointer
          ? machines.flatMap((m, i) => (evalPred(m.when ?? always, env) ? [i] : []))
          : [];
    if (owner < 0 && !pointer) {
      return keyed(c, on, lastB);
    }
    for (const i of candidates) {
      const m = machines[i];
      const index = m.transitions.findIndex(
        (t) => t.from === c.at[i] && t.on === on && evalPred(t.when ?? always, env)
      );
      if (index < 0) {
        continue;
      }
      const t = m.transitions[index];
      const id = `${m.id}#${index}`;
      fired.add(id);
      const at = c.at.map((state, j) => (j === i ? t.to : state));
      const out: Config[] = [];
      for (const after of t.does === undefined ? [c.v] : world.handler(m.id, t.does)(c.v)) {
        let next = [after];
        if (t.command !== undefined) {
          const ok = evalPred(world.requires.get(t.command) ?? always, envOf(terms, after, b));
          if (ok) {
            next = world.command(t.command)(after);
          } else {
            refused.add(id);
          }
        }
        out.push(...next.map((v) => ({ at, v, lastB })));
      }
      return out;
    }
    return [{ ...c, lastB }];
  };
  // a key nothing holds runs its command; once the command ran, the first machine at its start
  // state that applied before it and has a command: row whose guard holds after it takes the row
  const keyed = (c: Config, on: string, lastB: boolean): Config[] => {
    const command = world.keymap?.bindings.get(on);
    const before = envOf(terms, c.v, lastB);
    if (
      command === undefined ||
      !evalPred(world.keymap?.when ?? always, before) ||
      !evalPred(world.requires.get(command) ?? always, before)
    ) {
      return [{ ...c, lastB }];
    }
    const applied = machines.map((m) => evalPred(m.when ?? always, before));
    const out: Config[] = [];
    for (const v of world.command(command)(c.v)) {
      const after = envOf(terms, v, lastB);
      let taken: Config[] = [{ at: c.at, v, lastB }];
      for (const [i, m] of machines.entries()) {
        const index = m.transitions.findIndex(
          (t) =>
            t.from === m.initial &&
            t.on === `command:${command}` &&
            evalPred(t.when ?? always, after)
        );
        if (!applied[i] || index < 0) {
          continue;
        }
        const t = m.transitions[index];
        fired.add(`${m.id}#${index}`);
        const at = c.at.map((state, j) => (j === i ? t.to : state));
        const results = t.does === undefined ? [v] : world.handler(m.id, t.does)(v);
        taken = results.map((n) => ({ at, v: n, lastB }));
        break;
      }
      out.push(...taken);
    }
    return out;
  };
  while (queue.length > 0) {
    const c = queue.pop()!;
    const k = keyOf(c);
    if (seen.has(k)) {
      continue;
    }
    seen.set(k, c);
    c.at.forEach((state, i) => reached.add(`${machines[i].id}#${state}`));
    const nexts: Config[] = [];
    for (const on of POINTER) {
      for (const b of [false, true]) {
        nexts.push(...step(c, on, b, true));
      }
    }
    for (const on of keys) {
      nexts.push(...step(c, on, c.lastB, false));
    }
    edges.set(k, new Set(nexts.map(keyOf)));
    queue.push(...nexts);
  }
  // back in every machine's start state, other inputs may change anything: every all-idle
  // configuration is a start configuration, and all of them were seeded
  const stuck = new Map<string, Set<string>>();
  const returns = new Map<string, Set<string>>();
  machines.forEach((m, i) => {
    const home = new Set([...seen].filter(([, c]) => c.at[i] === m.initial).map(([k]) => k));
    let grew = true;
    while (grew) {
      grew = false;
      for (const [k, out] of edges) {
        if (!home.has(k) && [...out].some((n) => home.has(n))) {
          home.add(k);
          grew = true;
        }
      }
    }
    const bad = new Set<string>();
    const good = new Set<string>();
    for (const [k, c] of seen) {
      (home.has(k) ? good : bad).add(c.at[i]);
    }
    stuck.set(m.id, bad);
    returns.set(m.id, good);
  });
  return { fired, refused, reached, stuck, returns };
}
