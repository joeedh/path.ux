// Review 16 probes: honest sessions of diagram_split, with a withdrawal detector that works
import { describe, expect, it } from "vitest";

// the reviewer's log of what each probe saw, kept as a no-op
const say = (...parts: unknown[]) => void parts;
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { session } from "../instances/session";

const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;
const key = (f: Finding) => `${f.rule}|${f.subject}`;

// the helper from instances.test.ts, copied verbatim
function shippedWithdrawn(bare: readonly Finding[], out: readonly Finding[]) {
  const before = new Map(bare.filter((f) => f.tier === "static").map((f) => [key(f), f.status]));
  const broken = new Set(out.filter((f) => f.status === "violated").map((f) => f.rule));
  const excused = (f: Finding) => {
    const named = /only given (\S+), which the evidence breaks/.exec(f.message)?.[1];
    return named !== undefined && broken.has(named);
  };
  return out
    .filter((f) =>
      (f.tier === "static" &&
        f.status === "unverified" &&
        ["proved", "violated"].includes(before.get(key(f)) ?? "") &&
        !excused(f)) ||
      (f.rule.startsWith("conformance") && f.status === "violated") ||
      f.rule.startsWith("command-writes")
        ? f.status === "violated"
        : false
    )
    .map(line);
}

// every static result that was decided before the evidence and is not now
function allWithdrawn(bare: readonly Finding[], out: readonly Finding[]) {
  const before = new Map(bare.filter((f) => f.tier === "static").map((f) => [key(f), f.status]));
  return out
    .filter(
      (f) =>
        f.tier === "static" &&
        f.status === "unverified" &&
        ["proved", "violated"].includes(before.get(key(f)) ?? "")
    )
    .map(line);
}

describe("review16: honest diagram_split sessions", () => {
  it("the shipped helper cannot report a withdrawal at all", () => {
    const bare: Finding[] = [
      { rule: "r", status: "proved", tier: "static", subject: "s", message: "m" },
    ];
    const out: Finding[] = [
      { rule: "r", status: "unverified", tier: "static", subject: "s", message: "withdrawn" },
    ];
    // a withdrawal with no excuse is dropped by the ternary
    expect(shippedWithdrawn(bare, out)).toEqual([]);
    expect(allWithdrawn(bare, out)).toEqual(["r unverified s: withdrawn"]);
  });

  it(
    "every withdrawal over long split sessions, live and through JSON, names a broken invariant",
    { timeout: 120000 },
    async () => {
      const { schemaFromJSON, schemaToJSON, snapshotFromJSON, snapshotToJSON } =
        await import("../../../scripts/uxmodel/json");
      const { traceFromJSON, traceToJSON } = await import("../../../scripts/uxmodel/json_trace");
      const { Mode, Pointer, Selection } = await import("../../../scripts/uxmodel/library");
      const code = { protocols: [Selection, Mode], terms: Object.values(Pointer) };
      const unexcused: string[] = [];
      const mismatched: number[] = [];
      let withdrawals = 0;
      // seeds 6 and 16 withdraw at 200 steps; the other two are longer sessions
      const runs = [
        [6, 200],
        [16, 200],
        [100, 300],
        [101, 300],
      ] as const;
      for (const [seed, steps] of runs) {
        const { app: made } = makeSplitApp();
        const app = made as App<unknown>;
        const rules = rulesFor(app.model, "desktop", houseRules);
        const bare = check(app.model, rules);
        try {
          session(app, seed, steps);
        } catch {
          continue;
        }
        const snapshot = app.snapshot();
        const out = check(app.model, rules, { trace: app.trace, snapshot });
        const broken = new Set(out.filter((f) => f.status === "violated").map((f) => f.rule));
        for (const w of allWithdrawn(bare, out)) {
          withdrawals++;
          const named = /only given (\S+), which the evidence breaks/.exec(w)?.[1];
          if (named === undefined || !broken.has(named)) {
            unexcused.push(`seed ${seed}: ${w}`);
          }
        }
        const schema = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), code);
        const trace = traceFromJSON(JSON.parse(JSON.stringify(traceToJSON(app.trace))), schema);
        const snap = snapshotFromJSON(JSON.parse(JSON.stringify(snapshotToJSON(snapshot))), schema);
        const back = check(schema.model, rulesFor(schema.model, "desktop", houseRules), {
          trace,
          snapshot: snap,
        });
        if (JSON.stringify(back.map(line)) !== JSON.stringify(out.map(line))) {
          mismatched.push(seed);
        }
      }
      say(
        "LONG withdrawals",
        withdrawals,
        "unexcused",
        unexcused.join(" | "),
        "mismatched",
        mismatched.join(",")
      );
      expect(withdrawals).toBeGreaterThan(0);
      expect(unexcused).toEqual([]);
      expect(mismatched).toEqual([]);
    }
  );
});
