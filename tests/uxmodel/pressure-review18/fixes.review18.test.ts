// Review 18 probes: neighbours of the review 17 fixes
import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { makeSplitApp, V, ZoomReset } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const LOG = join(tmpdir(), "probe18.log");
const say = (...parts: unknown[]) =>
  appendFileSync(LOG, parts.map(String).join(" ") + String.fromCharCode(10));
const line = (f: Finding) =>
  `${f.rule} ${f.status} ${f.tier} ${f.subject}: ${f.message}${f.instance ? ` [${f.instance}]` : ""}`;
const bad = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);
const desk = (app: App<unknown>, extra: Rule[] = []) => {
  const r = rulesFor(app.model, "desktop", houseRules);
  return { ...r, rules: [...r.rules, ...extra] };
};
function split() {
  const made = makeSplitApp();
  return { ...made, app: made.app as App<unknown> };
}
const twoApart = (app: App<unknown>) => {
  app.pressKey("=");
  app.useInstance("B");
  app.pressKey("G");
};

describe("review18: item 1", () => {
  it("a shared term defined through a correctly declared instance definition", () => {
    const { app } = split();
    const Zoomed = state("view.zoomed", bool, { instanceOf: "canvas" });
    const Again = state("view.again", bool);
    app.derive(Zoomed, eq(V.zoom, "2"));
    app.derive(Again, eq(Zoomed, true));
    twoApart(app);
    const out = check(app.model, desk(app), { snapshot: app.snapshot(), trace: app.trace });
    say(
      "CHAIN problems:",
      out
        .filter((f) => f.rule === "well-formed")
        .map(line)
        .join(" | ")
    );
    say("CHAIN bad:", bad(out).join(" | "));
    expect(out.some((f) => f.rule === "well-formed" && f.message.includes("view.again"))).toBe(
      true
    );
    expect(bad(out)).toEqual([]);
  });

  it("a shared term defined through a mis-declared shared definition", () => {
    const { app } = split();
    const Zoomed = state("view.zoomed", bool);
    const Again = state("view.again", bool);
    app.derive(Zoomed, eq(V.zoom, "2"));
    app.derive(Again, eq(Zoomed, true));
    twoApart(app);
    app.useInstance("A");
    app.pressKey("G");
    const out = check(app.model, desk(app), { snapshot: app.snapshot(), trace: app.trace });
    say(
      "MIS-CHAIN problems:",
      out
        .filter((f) => f.rule === "well-formed")
        .map(line)
        .join(" | ")
    );
    say("MIS-CHAIN bad:", bad(out).join(" | "));
    say(
      "MIS-CHAIN again:",
      out
        .filter((f) => f.rule.includes("view.again"))
        .map(line)
        .join(" | ")
    );
    expect(bad(out)).toEqual([]);
  });

  it("a guarantee and a requires reading the mis-declared term", () => {
    const { app } = split();
    const Zoomed = state("view.zoomed", bool);
    app.derive(Zoomed, eq(V.zoom, "2"));
    const Unzoom = tool({
      id      : "view.unzoom",
      name    : "Unzoom",
      requires: eq(Zoomed, true),
      writes  : [V.zoom],
      run     : () => {},
    });
    app.setScreenKeymap(keymap("screen2", [["F8", Unzoom]]) as never);
    const guarantee: Rule = {
      kind   : "enabled",
      id     : "probe.unzoom-at-2",
      why    : "test",
      command: "view.unzoom",
      when   : eq(V.zoom, "2"),
      expect : true,
    } as Rule;
    twoApart(app);
    app.pressKey("F8");
    const bare = check(app.model, desk(app, [guarantee]));
    const out = check(app.model, desk(app, [guarantee]), {
      snapshot: app.snapshot(),
      trace   : app.trace,
    });
    say(
      "GUARANTEE bare:",
      bare
        .filter((f) => f.rule === guarantee.id)
        .map(line)
        .join(" | ")
    );
    say(
      "GUARANTEE ev:",
      out
        .filter((f) => f.rule === guarantee.id)
        .map(line)
        .join(" | ")
    );
    say("GUARANTEE bad:", bad(out).join(" | "));
    // the guarantee holds in the app: it must not be decided violated
    expect(
      [...bare, ...out].filter((f) => f.rule === guarantee.id && f.status === "violated")
    ).toEqual([]);
  });
});

describe("review18: item 2", () => {
  // the split app with the fallback on, a key pressed in the outline, a host that lies about it
  function lied(open: 1 | 2, openedByPrevious: boolean) {
    const { app, doc, canvas } = split();
    app.instances.delete("B");
    doc.views.delete("B");
    app.useInstance("A");
    app.setTryOtherEditors(true);
    if (open === 2 && !openedByPrevious) {
      doc.views.set("B", { zoom: "1", grid: false });
      app.openInstance(canvas as never, "B");
      app.useInstance("A");
    }
    if (openedByPrevious) {
      // a key whose tool opens B, as splitting the area would
      const Split = tool({
        id    : "view.split",
        name  : "Split",
        writes: [],
        run: () => {
          doc.views.set("B", { zoom: "1", grid: false });
          app.openInstance(canvas as never, "B");
          app.useInstance("A");
        },
      });
      app.setScreenKeymap(keymap("screen2", [["F6", Split]]) as never);
      app.pressKey("F6");
    }
    app.active = app.editors.find((e) => e.scope.id === "outline");
    app.pressKey("ctrl+A");
    const trace = app.trace.map((e, i) =>
      i === app.trace.length - 1
        ? { ...e, takenBy: "keymap canvas", command: "diagram.select_all" }
        : e
    );
    return check(app.model, desk(app), { trace })
      .filter((f) => f.rule === "conformance.keys")
      .map(line);
  }
  it("one open, two open, and two after the previous input opened the second", () => {
    say("KEY one:", lied(1, false).join(" | "));
    say("KEY two:", lied(2, false).join(" | "));
    say("KEY opened by previous:", lied(2, true).join(" | "));
  });
});

describe("review18: item 3", () => {
  const Loaded = state("s.loaded", bool);
  function loadTrace() {
    const doc = { loaded: false };
    const Load = tool({
      id          : "s.load",
      name        : "Load",
      writes      : [Loaded],
      asynchronous: true,
      run         : (ctx: typeof doc) => void (ctx.loaded = true),
    });
    const Look = tool({ id: "s.look", name: "Look", writes: [], run: () => {} });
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
    ) as App<unknown>;
    app.state(Loaded, () => doc.loaded);
    app.pressKey("K");
    app.pressKey("L");
    app.settle();
    app.pressKey("K");
    return app;
  }
  type Ev = { trace?: readonly TraceEvent[] };
  const rule = (id: string, ok: (e: Ev) => boolean): Rule =>
    ({
      kind: "custom",
      id,
      why  : "test",
      check: (_m: unknown, e: Ev) => [{ ok: ok(e), subject: id, message: id, tier: "trace" }],
    }) as unknown as Rule;
  it("each way of reading", () => {
    const app = loadTrace();
    const after = (e: TraceEvent) => e.after.values.get(Loaded) === true;
    const rules = [
      rule("r.none", () => false),
      rule("r.settled-only", (e) => e.trace![0]!.after.values.get(Loaded) === true),
      rule("r.helper", (e) => after(e.trace![1]!)),
      rule("r.destructure", (e) => {
        const { after: a } = e.trace![1]!;
        return a.values.get(Loaded) === true;
      }),
      rule("r.spread", (e) => ({ ...e.trace![1]! }).after.values.get(Loaded) === true),
      rule("r.next-before", (e) => e.trace![2]!.before.values.get(Loaded) === true),
      rule("r.values", (e) => {
        const ev = Object.values(e.trace![1]!) as unknown[];
        return ev.length < 0;
      }),
      rule("r.descriptor", (e) => {
        const d = Object.getOwnPropertyDescriptor(e.trace![1]!, "after")!;
        return ((d.get?.() ?? d.value) as TraceEvent["after"]).values.get(Loaded) === true;
      }),
    ];
    const out = check(app.model, desk(app, rules), { trace: app.trace });
    say(
      "CUSTOM:",
      out
        .filter((f) => f.rule.startsWith("r."))
        .map((f) => `${f.rule}=${f.status}`)
        .join(" ")
    );
    const status = (id: string) => out.find((f) => f.rule === id)?.status;
    expect(status("r.none")).toBe("violated");
    expect(status("r.settled-only")).toBe("violated");
    for (const id of ["r.helper", "r.destructure", "r.spread", "r.next-before", "r.descriptor"]) {
      expect([id, status(id)]).toEqual([id, "unverified"]);
    }
  });
});

describe("review18: item 4", () => {
  it("a shared control whose presence the host reads from the instance not in use", () => {
    const { app } = split();
    app.add(
      new Probe(
        "viewbar",
        [],
        (ux) => void ux.toolbar().tool(ZoomReset as never, { present: eq(V.zoom, "2") })
      ) as never
    );
    app.useInstance("A");
    twoApart(app);
    // B is in use at zoom 1: the control should be absent; the dishonest host shows it
    const id = "viewbar/cmd:view.zoom_reset";
    const trace = app.trace.map((e) => ({
      ...e,
      after: {
        ...e.after,
        present: new Map([...(e.after.present ?? []), [id, !(e.after.present?.get(id) ?? false)]]),
      },
    }));
    const snap = app.snapshot();
    const lieSnap = {
      ...snap,
      nodes: new Map(
        [...snap.nodes].map(([k, v]) => [k, k === id ? { ...v, present: !v.present } : v])
      ),
    };
    const t = check(app.model, desk(app), { trace }).filter(
      (f) => f.rule === "conformance.presence"
    );
    const s = check(app.model, desk(app), { snapshot: lieSnap }).filter(
      (f) => f.rule === "conformance.presence"
    );
    say("PRESENCE trace:", t.map(line).join(" | "));
    say("PRESENCE snapshot:", s.map(line).join(" | "));
    expect(t.map((f) => f.status)).toContain("violated");
    expect(s.map((f) => f.status)).toContain("violated");
  });
});
