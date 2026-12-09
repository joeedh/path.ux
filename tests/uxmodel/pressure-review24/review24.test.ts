// Review 24 probes: quiet-refusal matches a refusal or an input nothing took
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { schemaProblems } from "../../../scripts/uxmodel/json_check";
import { QuietRefusal } from "../../../scripts/uxmodel/library";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { state, type Term } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { num, str } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const label = state("r24.label", str);
const zoom = state("r24.zoom", num);
const other = state("r24.other", num);

function make() {
  const ctx = { label: "a", zoom: 1, other: 0 };
  const Zoom = tool({ id: "r24.zoom", name: "Zoom", writes: [zoom], run: () => void ctx.zoom++ });
  const ids = { field: "" };
  const app = appOf(
    ctx,
    new Probe<typeof ctx>("ed", [keymap("ed", [["Z", Zoom]])], (ux) => {
      ux.state(label, () => ctx.label)
        .state(zoom, () => ctx.zoom)
        .state(other, () => ctx.other);
      ux.toolbar().tool(Zoom);
      ids.field = ux.textField("label", "Label").node;
    })
  );
  app.click("ed/cmd:r24.zoom");
  const base = app.trace[0];
  const input = (fields: Partial<TraceEvent>, changes: [Term, unknown][]): TraceEvent => ({
    ...base,
    ...fields,
    after: { ...base.before, values: new Map([...base.before.values, ...changes]) },
  });
  const out = (event: TraceEvent) =>
    check(app.model, rulesFor(app.model, "test", [QuietRefusal]), { trace: [event] })
      .filter((f) => f.status === "violated" || f.status === "unverified")
      .filter((f) => !f.message.startsWith("no recorded input was compared"))
      .filter((f) => f.tier === "trace" && f.rule !== "conformance.requires")
      .map((f) => `${f.rule} ${f.status}: ${f.message}`);
  return { app, ids, input, out };
}

describe("review24", () => {
  it("an input nothing took whose command ran and wrote what it declares", () => {
    const { input, out } = make();
    const timer = input(
      { input: "other timer autozoom", takenBy: "nothing", command: "r24.zoom", ran: true },
      [[zoom, 2]]
    );
    const r = out(timer);
    // a command that ran and changed only its writes is no quiet refusal
    expect(r.filter((l) => l.startsWith("trace.quiet-refusal violated"))).toEqual([]);
  });

  it("a refusal under each taker, with and without text, settled or not, on other", () => {
    const { ids, input, out } = make();
    for (const takenBy of [
      "keymap ed",
      "control ed/cmd:r24.zoom",
      `field ${ids.field}`,
      "raw x",
      "unknown y",
      "focus",
      "nothing",
    ]) {
      for (const refusal of ["No", undefined]) {
        const e = input({ takenBy, command: "r24.zoom", ran: false, refusal }, [[other, 1]]);
        const qr = (ev: TraceEvent) =>
          out(ev)
            .filter((l) => l.startsWith("trace.quiet-refusal"))
            .map((l) => l.split(":")[0]);
        // the refusal half holds it whatever the taker; a state still moving is a doubt
        expect(qr(e)).toEqual(["trace.quiet-refusal violated"]);
        expect(qr({ ...e, settled: false, waitingOn: [] })).toEqual([
          "trace.quiet-refusal unverified",
        ]);
        expect(qr({ ...e, input: "other timer t" })).toEqual(["trace.quiet-refusal violated"]);
      }
    }
  });

  it("a half-run with no command: who reports the stray change", () => {
    const { ids, input, out } = make();
    for (const [takenBy, inp] of [
      ["nothing", "key Space"],
      ["raw x", "key Space"],
      [`field ${ids.field}`, "key A"],
      ["keymap ed", "key Space"],
    ] as const) {
      const e = input({ input: inp, takenBy, command: undefined, ran: false }, [[other, 1]]);
      const writes = out(e).filter((l) => !l.startsWith("conformance.keys"));
      expect(writes).toEqual(
        takenBy === "nothing"
          ? [
              "trace.quiet-refusal violated: r24.other changed",
              "conformance.declared-change violated: input 0 (key Space): r24.other changed though nothing declared took it",
            ]
          : takenBy === "raw x"
            ? [
                "conformance.declared-change unverified: input 0 (key Space): r24.other changed in code the model cannot read",
              ]
            : takenBy === "keymap ed"
              ? [
                  "conformance.declared-change unverified: input 0 (key Space): r24.other changed, and nothing of the model declares what keymap ed may change",
                ]
              : [
                  `conformance.declared-change unverified: input 0 (key A): r24.other changed, and the field ${ids.field} declares no writes, so nothing says what it may change`,
                ]
      );
    }
    const running = input(
      {
        command  : "r24.zoom",
        ran      : false,
        settled  : false,
        waitingOn: [{ kind: "tool", command: "r24.zoom" }],
      },
      [[other, 1]]
    );
    expect(out(running).filter((l) => l.startsWith("trace.quiet-refusal"))).toEqual([
      "trace.quiet-refusal unverified: not compared, because the tool r24.zoom was still running when the input was recorded, so whether it ran is not said",
    ]);
  });

  it("the JSON form of the field", () => {
    const { app } = make();
    app.model.guarantees.push({ ...QuietRefusal, id: "r24.qr" });
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    const g = json.guarantees as unknown as { at: Record<string, unknown> }[];
    expect(g[0].at).toEqual({ refusedOrUntaken: true });
    for (const bad of [false, "yes", 1]) {
      g[0].at = { refusedOrUntaken: bad };
      expect(schemaProblems(json as never)).toEqual([
        `guarantees[0].at.refusedOrUntaken: expected true, got ${JSON.stringify(bad)}`,
      ]);
    }
  });
});
