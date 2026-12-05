// Compares the path analysis of machines with a simulation of small random machines over two
// boolean terms, a term derived from them and one event fact
import { describe, expect, it } from "vitest";
import {
  DESKTOP,
  machine,
  row,
  type MachineDef,
  type TransitionDef,
} from "../../scripts/uxmodel/machine";
import { MachinePaths, type Effects } from "../../scripts/uxmodel/machine_paths";
import { definitionPred } from "../../scripts/uxmodel/check_frame";
import {
  always,
  and,
  eq,
  evalPred,
  fact,
  not,
  or,
  state,
  type Pred,
  type Term,
} from "../../scripts/uxmodel/predicate";
import { bool } from "../../scripts/uxmodel/types";

const x = state("ms.x", bool);
const y = state("ms.y", bool);
const z = state("ms.z", bool);
const b = fact("ms.b", bool);
const definition = { term: z, is: and(eq(x, true), eq(y, true)) };
const EVENTS = ["press", "release", "move"];
const STATES = ["s0", "s1", "s2"];

/** A handler or command as the simulation runs it: given the state, the states it may leave. */
type Effect = (s: Vals) => Vals[];
interface Vals {
  readonly x: boolean;
  readonly y: boolean;
}

function rng(seed: number) {
  let s = seed;
  return (n: number) => {
    // Math.imul keeps the product exact, so the low bits vary
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

function envOf(v: Vals, fb: boolean) {
  return (term: Term): unknown =>
    term === x ? v.x : term === y ? v.y : term === z ? v.x && v.y : term === b ? fb : undefined;
}

/** Lists every state a write of these terms can leave, keeping the others. */
function anyWrite(terms: readonly Term[] | undefined): Effect {
  const free = terms === undefined ? [x, y] : terms.flatMap((t) => (t === z ? [x, y] : [t]));
  return (v) => {
    const out: Vals[] = [];
    for (const nx of free.includes(x) ? [false, true] : [v.x]) {
      for (const ny of free.includes(y) ? [false, true] : [v.y]) {
        out.push({ x: nx, y: ny });
      }
    }
    return out;
  };
}

/** One deterministic implementation of a write: keep, set true, set false or flip. */
function oneWrite(terms: readonly Term[] | undefined, how: number): Effect {
  const free = terms === undefined ? [x, y] : terms.flatMap((t) => (t === z ? [x, y] : [t]));
  const f = (old: boolean) => [old, true, false, !old][how];
  return (v) => [{ x: free.includes(x) ? f(v.x) : v.x, y: free.includes(y) ? f(v.y) : v.y }];
}

interface Case {
  readonly def: MachineDef;
  readonly requires: Pred;
  readonly commandWrites?: readonly Term[];
}

function generate(r: (n: number) => number): Case {
  const atom = (): Pred => {
    const term = [x, y, z, x, y, b][r(6)];
    return eq(term, r(2) === 0);
  };
  const pred = (depth: number): Pred => {
    if (depth === 0 || r(3) === 0) {
      return atom();
    }
    const k = r(3);
    return k === 0
      ? not(pred(depth - 1))
      : k === 1
        ? and(atom(), pred(depth - 1))
        : or(atom(), pred(depth - 1));
  };
  const writesOf = (): readonly Term[] | undefined => [undefined, [], [x], [y], [z], [x, y]][r(6)];
  const rows: TransitionDef[] = [];
  // the first two rows lead away from the start, so that most tables have a path to judge
  const n = 3 + r(5);
  for (let i = 0; i < n; i++) {
    const from = i === 0 ? "s0" : i === 1 ? "s1" : ["s0", "s1", "s1", "s2"][r(4)];
    const to = i === 0 ? "s1" : i === 1 ? "s2" : STATES[r(3)];
    rows.push(
      row(from, EVENTS[r(3)], to, {
        when   : r(2) === 0 ? undefined : pred(1),
        does   : r(3) === 0 ? ["h1", "h2"][r(2)] : undefined,
        command: r(2) === 0 ? "c" : undefined,
      })
    );
  }
  const writes: Record<string, readonly Term[]> = {};
  for (const h of ["h1", "h2"]) {
    const w = writesOf();
    if (w !== undefined) {
      writes[h] = w;
    }
  }
  const when = r(2) === 0 ? undefined : pred(1);
  // a requirement that repeats a guard is the case a path decides
  const guards = [when, ...rows.map((t) => t.when)].filter((p) => p !== undefined);
  const stateOnly = (p: Pred) => !JSON.stringify(p).includes(b.path);
  const copies = guards.filter(stateOnly);
  return {
    def          : machine("ms", "s0", rows, when, writes),
    requires     : copies.length > 0 && r(3) > 0 ? copies[r(copies.length)] : pred(1),
    commandWrites: writesOf(),
  };
}

/** Runs every event from every start state, and records which rows fire and with what. */
function simulate(c: Case, handler: (name: string) => Effect, command: Effect) {
  const { def } = c;
  const fired = new Set<number>();
  const refused = new Set<number>();
  const reached = new Set<string>([def.initial]);
  const seen = new Set<string>();
  const configs: { m: string; v: Vals }[] = [];
  const queue: { m: string; v: Vals }[] = [];
  for (const vx of [false, true]) {
    for (const vy of [false, true]) {
      queue.push({ m: def.initial, v: { x: vx, y: vy } });
    }
  }
  while (queue.length > 0) {
    const { m, v } = queue.pop()!;
    const key = `${m}${v.x}${v.y}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    configs.push({ m, v });
    for (const on of EVENTS) {
      for (const fb of [false, true]) {
        const env = envOf(v, fb);
        if (m === def.initial && def.when !== undefined && !evalPred(def.when, env)) {
          continue;
        }
        const i = def.transitions.findIndex(
          (t) => t.from === m && t.on === on && evalPred(t.when ?? always, env)
        );
        if (i < 0) {
          continue;
        }
        const t = def.transitions[i];
        fired.add(i);
        reached.add(t.to);
        for (const after of t.does === undefined ? [v] : handler(t.does)(v)) {
          const ok = evalPred(c.requires, envOf(after, fb));
          if (t.command !== undefined && !ok) {
            refused.add(i);
          }
          const next = t.command !== undefined && ok ? command(after) : [after];
          for (const n of next) {
            // back in the start state, other inputs may change anything
            if (t.to === def.initial) {
              for (const vx of [false, true]) {
                for (const vy of [false, true]) {
                  queue.push({ m: t.to, v: { x: vx, y: vy } });
                }
              }
            } else {
              queue.push({ m: t.to, v: n });
            }
          }
        }
      }
    }
  }
  return { fired, refused, reached, configs };
}

describe("path analysis against simulation", () => {
  it("makes no claim the simulation contradicts", () => {
    const r = rng(4242);
    const wrong: string[] = [];
    let claims = 0;
    let undecided = 0;
    let decidedAway = 0;
    for (let n = 0; n < 4000; n++) {
      const c = generate(r);
      const effects: Effects = {
        commandWrites: () => c.commandWrites,
        definitions  : [definition],
      };
      const paths = new MachinePaths(c.def, {
        profile: DESKTOP,
        assume : [definitionPred(definition)],
        effects,
      });
      const loose = simulate(c, (h) => anyWrite(c.def.writes?.[h]), anyWrite(c.commandWrites));
      const strict = [0, 1, 2, 3].map((how) =>
        simulate(
          c,
          (h) => oneWrite(c.def.writes?.[h], how),
          oneWrite(c.commandWrites, (how + 1) % 4)
        )
      );
      const text = JSON.stringify(
        c.def.transitions.map((t) => [t.from, t.on, t.to, t.does, t.command])
      );
      c.def.transitions.forEach((t, i) => {
        const fires = paths.fires(i);
        if (fires === "no" && loose.fired.has(i)) {
          wrong.push(`no-fire ${i} ${text}`);
        }
        if (fires === "yes" && strict.some((s) => !s.fired.has(i))) {
          wrong.push(`fires ${i} ${text}`);
        }
        if (fires === "unknown") {
          undecided++;
        } else {
          claims++;
        }
        // a row that is always available fires from every configuration that reaches its state
        if (paths.available(i) && t.from !== c.def.initial) {
          for (const { m, v } of loose.configs.filter((config) => config.m === t.from)) {
            const taken = [false, true].some(
              (fb) =>
                c.def.transitions.findIndex(
                  (o) => o.from === m && o.on === t.on && evalPred(o.when ?? always, envOf(v, fb))
                ) === i
            );
            if (!taken) {
              wrong.push(`available ${i} ${JSON.stringify(v)} ${text}`);
            }
          }
        }
        if (t.command === undefined) {
          return;
        }
        const holds = paths.holds(i, c.requires);
        if (holds.status !== "unverified" && t.from !== "s0") {
          decidedAway++;
        }
        if (holds.status === "proved" && loose.refused.has(i)) {
          wrong.push(`proved ${i} ${text}`);
        }
        if (holds.status === "violated" && strict.some((s) => !s.refused.has(i))) {
          wrong.push(`violated ${i} ${text}`);
        }
        if (holds.status === "unverified") {
          undecided++;
        } else {
          claims++;
        }
      });
      for (const s of STATES) {
        const reach = paths.stateReach(s);
        if (reach === "no" && loose.reached.has(s)) {
          wrong.push(`unreached ${s} ${text}`);
        }
        if (reach === "yes" && strict.some((sim) => !sim.reached.has(s))) {
          wrong.push(`reached ${s} ${text}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    // most questions are decided, and many of them away from the start state
    expect(claims).toBeGreaterThan(undecided);
    expect(decidedAway).toBeGreaterThan(1000);
  }, 600_000);
});
