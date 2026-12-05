// Compares the machine path analysis with an independent interpreter of the mock host's dispatch
// (`simulate.ts`), over random pairs of machines on one surface. The shapes the first search
// cannot make are here: two machines with machine-level `when`, a set-valued term, a derived term
// two levels deep and over the set, key rows during a gesture, handlers of one name on both
// machines with separate declarations, two commands, and requirements that refuse
import { describe, expect, it } from "vitest";
import { check } from "../../../scripts/uxmodel/check";
import { definitionPred } from "../../../scripts/uxmodel/check_frame";
import { effectsOf, takenFirst } from "../../../scripts/uxmodel/check_machines";
import {
  DESKTOP,
  machine,
  row,
  transitionText,
  type MachineDef,
  type TransitionDef,
} from "../../../scripts/uxmodel/machine";
import { machineIssues } from "../../../scripts/uxmodel/machine_issues";
import { MachinePaths } from "../../../scripts/uxmodel/machine_paths";
import { Model, scope } from "../../../scripts/uxmodel/model";
import {
  and,
  atLeast,
  contains,
  eq,
  fact,
  isEmpty,
  not,
  or,
  state,
  type Pred,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { explore, freeOf, looseWrite, strictWrite, type Run, type World } from "./simulate";

const K = kind("R3SimK");
const terms = {
  x: state("r3sim.x", bool),
  y: state("r3sim.y", bool),
  s: state("r3sim.s", setOf(ref(K))),
  z: state("r3sim.z", bool),
  w: state("r3sim.w", bool),
  b: fact("r3sim.b", bool),
};
const { x, y, s, z, w, b } = terms;
const definitions = [
  { term: z, is: and(eq(x, true), eq(y, true)) },
  { term: w, is: or(eq(z, true), contains(s, "a")) },
];
const assume = definitions.map(definitionPred);
const STATES = ["i", "p", "q"];
const EVENTS = ["press", "release", "move", "key:Escape"];
const COMMANDS = ["c1", "c2"];
const STRICT = [0, 1, 2, 3];

function rng(seed: number) {
  let v = seed;
  return (n: number) => {
    v = (Math.imul(v, 1103515245) + 12345) >>> 0;
    return (v >>> 8) % n;
  };
}

interface Case {
  readonly machines: MachineDef[];
  readonly requires: Map<string, Pred>;
  readonly commandWrites: Map<string, readonly Term[] | undefined>;
}

function generate(r: (n: number) => number, keysAtStart: boolean): Case {
  const atoms: (() => Pred)[] = [
    () => eq(x, r(2) === 0),
    () => eq(y, r(2) === 0),
    () => eq(z, r(2) === 0),
    () => eq(w, r(2) === 0),
    () => contains(s, "a"),
    () => isEmpty(s),
    () => atLeast(s, 2),
    () => eq(b, r(2) === 0),
  ];
  const stateAtoms = atoms.slice(0, 7);
  const pred = (depth: number, pool = atoms): Pred => {
    const atom = () => pool[r(pool.length)]();
    if (depth === 0 || r(3) === 0) {
      return atom();
    }
    const k = r(3);
    return k === 0
      ? not(pred(depth - 1, pool))
      : k === 1
        ? and(atom(), pred(depth - 1, pool))
        : or(atom(), pred(depth - 1, pool));
  };
  const writesOf = (): readonly Term[] | undefined =>
    [undefined, [], [x], [y], [z], [s], [w], [x, s]][r(8)];
  const machines = ["ma", "mb"].map((id) => {
    const rows: TransitionDef[] = [];
    const n = 2 + r(4);
    for (let i = 0; i < n; i++) {
      const from = i === 0 ? "i" : STATES[r(3)];
      const events = from === "i" && !keysAtStart ? EVENTS.slice(0, 3) : EVENTS;
      rows.push(
        row(from, i === 0 ? "press" : events[r(events.length)], i === 0 ? "p" : STATES[r(3)], {
          when    : r(2) === 0 ? undefined : pred(1),
          does    : r(2) === 0 ? ["h1", "h2"][r(2)] : undefined,
          command : r(2) === 0 ? COMMANDS[r(2)] : undefined,
          restores: r(2) === 0 ? true : undefined,
        })
      );
    }
    const writes: Record<string, readonly Term[]> = {};
    for (const h of ["h1", "h2"]) {
      const declared = writesOf();
      if (declared !== undefined) {
        writes[h] = declared;
      }
    }
    return machine(id, "i", rows, r(3) === 0 ? pred(1) : undefined, writes);
  });
  const guards = machines.flatMap((m) => m.transitions.flatMap((t) => (t.when ? [t.when] : [])));
  const stateOnly = guards.filter((p) => !JSON.stringify(p).includes(b.path));
  const requires = new Map(
    COMMANDS.map((c) => [
      c,
      stateOnly.length > 0 && r(2) === 0 ? stateOnly[r(stateOnly.length)] : pred(1, stateAtoms),
    ])
  );
  const commandWrites = new Map(COMMANDS.map((c) => [c, writesOf()]));
  return { machines, requires, commandWrites };
}

function modelOf(c: Case): Model {
  const model = new Model();
  model.addScope(scope("ed", "Ed"));
  for (const id of COMMANDS) {
    model.addCommand({
      id,
      name    : id,
      opaque  : false,
      reads   : [],
      requires: c.requires.get(id),
      writes  : c.commandWrites.get(id),
    });
  }
  for (const def of c.machines) {
    model.addMachine(def);
  }
  model.setSurface({
    node       : "ed/surface:v",
    scope      : "ed",
    machines   : c.machines.map((m) => m.id),
    rawHandlers: 0,
  });
  model.definitions.push(...definitions);
  return model;
}

function worldOf(c: Case, how: number | "loose"): World {
  const effect = (writes: readonly Term[] | undefined, offset: number) => {
    const free = freeOf(terms, writes);
    return how === "loose" ? looseWrite(free) : strictWrite(free, (how + offset) % 4);
  };
  return {
    terms,
    machines: c.machines,
    requires: c.requires,
    handler : (m, h) => effect(c.machines.find((d) => d.id === m)?.writes?.[h], 0),
    command : (id) => effect(c.commandWrites.get(id), 1),
  };
}

interface Tally {
  readonly wrong: Map<string, string[]>;
  /** For each question, how many answers were decided and how many were not. */
  readonly asked: Map<string, { decided: number; unknown: number }>;
}

function judge(c: Case, tally: Tally) {
  const addTo = (kind: string, text: string) => {
    const list = tally.wrong.get(kind) ?? [];
    list.push(text);
    tally.wrong.set(kind, list);
  };
  const keys = ["key:Escape"];
  const loose = explore(worldOf(c, "loose"), keys);
  const strict: Run[] = STRICT.map((how) => explore(worldOf(c, how), keys));
  const model = modelOf(c);
  const effects = effectsOf(model);
  const text = JSON.stringify(c.machines.map((m) => [m.when, m.transitions, m.writes]));
  const claim = (question: string, decided: boolean) => {
    const entry = tally.asked.get(question) ?? { decided: 0, unknown: 0 };
    tally.asked.set(question, entry);
    entry[decided ? "decided" : "unknown"]++;
  };

  for (const def of c.machines) {
    // a contradiction in a machine with a key row out of its start state is counted apart
    const keyStart = def.transitions.some((t) => t.from === def.initial && t.on.startsWith("key:"));
    const add = (kind: string, text: string) =>
      addTo(keyStart ? `${kind} (key row at start)` : kind, text);
    const paths = new MachinePaths(def, {
      profile: DESKTOP,
      assume,
      takenFirst: takenFirst(model, def.id),
      effects,
    });
    def.transitions.forEach((t, i) => {
      const id = `${def.id}#${i}`;
      const fires = paths.fires(i);
      claim("fires", fires !== "unknown");
      if (fires === "no" && loose.fired.has(id)) {
        add("fires-no", `${id} ${text}`);
      }
      if (fires === "yes" && strict.some((run) => !run.fired.has(id))) {
        add("fires-yes", `${id} ${text}`);
      }
      if (!paths.mayFire(i) && loose.fired.has(id)) {
        add("mayFire", `${id} ${text}`);
      }
      if (t.command === undefined) {
        return;
      }
      const holds = paths.holds(i, c.requires.get(t.command)!);
      claim("holds", holds.status !== "unverified");
      if (holds.status === "proved" && loose.refused.has(id)) {
        add("holds-proved", `${id} ${text}`);
      }
      if (holds.status === "never" && loose.fired.has(id)) {
        add("holds-never", `${id} ${text}`);
      }
      if (holds.status === "violated" && strict.some((run) => !run.refused.has(id))) {
        add("holds-violated", `${id} ${text}`);
      }
      // an undecided answer that no run of any implementation could contradict as `proved`
      if (holds.status === "unverified") {
        const kind = loose.refused.has(id) ? "refused-somewhere" : "never-refused";
        claim(`holds undecided, ${kind}`, false);
      }
    });
    const back = paths.mayReturn();
    const surely = paths.surelyReturns();
    for (const st of STATES) {
      const where = `${def.id}#${st}`;
      const reach = paths.stateReach(st);
      claim("stateReach", reach !== "unknown");
      if (reach === "no" && loose.reached.has(where)) {
        add("reach-no", `${where} ${text}`);
      }
      if (reach === "yes" && strict.some((run) => !run.reached.has(where))) {
        add("reach-yes", `${where} ${text}`);
      }
      if (loose.reached.has(where) && !back.has(st) && loose.returns.get(def.id)!.has(st)) {
        add("mayReturn", `${where} ${text}`);
      }
      if (surely.has(st) && loose.stuck.get(def.id)!.has(st)) {
        add("surelyReturns", `${where} ${text}`);
      }
    }

    // the sure issues of the structural check, which reports them as violations
    for (const issue of machineIssues(def, DESKTOP, assume, effects)) {
      if (issue.undecided) {
        continue;
      }
      const rows = def.transitions.flatMap((t, i) =>
        transitionText(t) === issue.subject ? [`${def.id}#${i}`] : []
      );
      const where = `${def.id}#${issue.subject}`;
      switch (issue.kind) {
        case "unreachable-state":
          if (loose.reached.has(where)) {
            add("issue-unreachable-state", `${where} ${text}`);
          }
          break;
        case "trap-state":
          if (loose.returns.get(def.id)!.has(issue.subject)) {
            add("issue-trap-state", `${where} ${text}`);
          }
          break;
        case "no-cancel": {
          const restoring = def.transitions.flatMap((t, i) =>
            t.from === issue.subject && t.restores ? [`${def.id}#${i}`] : []
          );
          if (restoring.some((id) => loose.fired.has(id))) {
            add("issue-no-cancel", `${where} ${text}`);
          }
          break;
        }
        case "dead-row":
        case "unfireable-row":
          // two rows with one text cannot be told apart, so both must fire
          if (rows.every((id) => loose.fired.has(id))) {
            add(`issue-${issue.kind}`, `${where} ${text}`);
          }
          break;
        case "unreachable-command": {
          const any = def.transitions.some(
            (t, i) => t.command === issue.subject && loose.fired.has(`${def.id}#${i}`)
          );
          if (any) {
            add("issue-unreachable-command", `${where} ${text}`);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  // a machine proved sound claims that each of its states is reachable
  const findings = check(model, {
    name : "sim",
    rules: [{ kind: "machines-sound", id: "ms", why: "sim" }],
  });
  for (const finding of findings) {
    if (finding.rule !== "ms" || finding.status !== "proved") {
      continue;
    }
    const def = c.machines.find((m) => m.id === finding.subject)!;
    const unreached = STATES.filter(
      (st) =>
        def.transitions.some((t) => t.from === st || t.to === st) &&
        strict.some((run) => !run.reached.has(`${def.id}#${st}`))
    );
    if (unreached.length > 0) {
      addTo("proved-sound-unreached", `${def.id}#${unreached.join(",")} ${text}`);
    }
  }
}

function search(seed: number, cases: number, keysAtStart: boolean) {
  const r = rng(seed);
  const tally: Tally = { wrong: new Map(), asked: new Map() };
  for (let n = 0; n < cases; n++) {
    judge(generate(r, keysAtStart), tally);
  }
  const wrong = Object.fromEntries([...tally.wrong].map(([k, v]) => [k, v.length]));
  const asked = Object.fromEntries(
    [...tally.asked].map(([k, v]) => [k, `${v.unknown}/${v.decided + v.unknown} undecided`])
  );
  return { wrong, asked, first: [...tally.wrong].map(([k, v]) => `${k} ${v[0]}`) };
}

describe("review 3: path analysis against an independent interpreter", () => {
  it("machines whose start rows are pointer rows", () => {
    const { wrong, asked } = search(9001, 1000, false);
    // FAULT (K2): a machine proved sound has a state no run reaches, because an earlier machine
    // on the surface takes the press that leads there. No other claim is contradicted
    expect(wrong).toEqual({ "proved-sound-unreached": 5 });
    // 18 of the undecided requirements no run refuses, so `proved` was sound there: lost results
    expect(asked).toEqual({
      fires                               : "403/6892 undecided",
      holds                               : "998/3455 undecided",
      "holds undecided, never-refused"    : "18/18 undecided",
      "holds undecided, refused-somewhere": "980/980 undecided",
      stateReach                          : "65/6000 undecided",
    });
  }, 60_000);

  it("machines with key rows out of the start state", () => {
    const { wrong } = search(77, 600, true);
    // FAULT (K1): a key row out of the start state is said to fire, and every claim downstream of
    // it inherits that
    expect(wrong).toEqual({
      "fires-yes (key row at start)"     : 280,
      "holds-violated (key row at start)": 72,
      "reach-yes (key row at start)"     : 86,
      "proved-sound-unreached"           : 5,
    });
  }, 60_000);
});
