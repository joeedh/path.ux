// J82: a known fault of the checker. A command the model declares to finish later can write after a
// later input has settled, and the drift before the next input is then reported violated
import { describe, expect, it } from "vitest";
import { type Finding } from "../../../scripts/uxmodel/check";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

const Loaded = state("j82.loaded", bool);
const Other = state("j82.other", bool);

// a load the model declares to finish later, a key that writes nothing, and a term no tool writes
function loadApp() {
  const doc = { loaded: false, other: false };
  const Load = tool({
    id          : "j82.load",
    name        : "Load",
    writes      : [Loaded],
    asynchronous: true,
    run         : (ctx: typeof doc) => void (ctx.loaded = true),
  });
  const Look = tool({ id: "j82.look", name: "Look", writes: [], run: () => {} });
  const app = appOf(
    doc,
    new Probe(
      "pane",
      [
        keymap("pane", [
          ["L", Load],
          ["K", Look],
        ]),
      ],
      () => {}
    )
  );
  app.state(Loaded, () => doc.loaded).state(Other, () => doc.other);
  return { app, doc };
}

const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;
const declaredChange = (out: readonly Finding[]) =>
  out.filter((f) => f.rule === "conformance.declared-change" && f.tier !== "static").map(line);
// the paint recorder marks an input settled once its own tool's exec returned, so the trace says
// nothing of the load still running
const asPaintRecords = (trace: readonly TraceEvent[]) =>
  trace.map(({ settled: _, waitingOn: __, ...event }) => event);

describe("J82: a late write of a command declared to finish later", () => {
  it("KNOWN FAULT (J82): is reported violated when it lands after a later input settled", () => {
    const { app, doc } = loadApp();
    app.pressKey("L");
    app.pressKey("K");
    app.settle();
    // a write no tool declares, in the same gap
    doc.other = true;
    app.pressKey("K");
    const out = run({ ...app, trace: asPaintRecords(app.trace) } as typeof app, houseRules, {
      trace: true,
    });
    // a fix of J82 flips this: j82.load declares that it writes j82.loaded and was still pending,
    // so that drift becomes unverified, naming j82.load; j82.other stays violated
    expect(declaredChange(out).filter((l) => l.includes(" violated "))).toEqual([
      "conformance.declared-change violated state: before input 2 (key K): j82.loaded, j82.other changed outside any input",
    ]);
  });
});
