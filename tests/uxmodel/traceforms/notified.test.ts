// A notification about a term with one value for each instance names the instance: `path@<id>`
import { describe, expect, it } from "vitest";

import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { jsonProblems, line, roundTrip } from "./forms";

/** The split app with each canvas's zoom watched, after A zoomed in. */
function zoomed() {
  const { app } = makeSplitApp();
  const binding = app.model.bindings.get(V.zoom)!;
  app.model.bindings.set(V.zoom, { ...binding, watched: true });
  app.pressKey("=");
  const event = app.trace.at(-1)!;
  expect(event.instance).toBe("A");
  return { app: app as App<unknown>, event };
}

const watched = (app: App<unknown>, trace: readonly TraceEvent[]) =>
  check(app.model, rulesFor(app.model, "desktop", houseRules), { trace }).filter(
    (f) => f.rule === "conformance.watched"
  );
const statuses = (found: readonly Finding[]) => found.map((f) => f.status);

/** The state with instance `id`'s zoom set to `zoom`. */
const zoomOf = (state: TraceState, id: string, zoom: string): TraceState => ({
  ...state,
  instances: state.instances!.map((r) =>
    r.id === id ? { ...r, values: new Map([...r.values, [V.zoom, zoom]]) } : r
  ),
});

describe("a notification about an instance term", () => {
  it("covers the change of the instance it names", () => {
    const { app, event } = zoomed();
    expect(statuses(watched(app, [{ ...event, notified: ["view.zoom@A"] }]))).toEqual(["observed"]);
  });

  it("does not cover the change of another instance", () => {
    const { app, event } = zoomed();
    const found = watched(app, [{ ...event, notified: ["view.zoom@B"] }]);
    expect(found.map(line)).toEqual([
      "conformance.watched violated state: input 0 (key =): view.zoom@A changed and its watchers were not told",
    ]);
  });

  it("is unverified when it names no instance, since the plain path says not which", () => {
    const { app, event } = zoomed();
    const found = watched(app, [{ ...event, notified: ["view.zoom"] }]);
    expect(statuses(found)).toEqual(["unverified"]);
    expect(found[0].message).toMatch(/view\.zoom@A changed, and the notification view\.zoom/);
  });

  it("is needed for a change to an instance other than the input's own", () => {
    const { app, event } = zoomed();
    const after = zoomOf(event.after, "B", "4");
    expect(watched(app, [{ ...event, after, notified: ["view.zoom@A"] }]).map(line)).toEqual([
      "conformance.watched violated state: input 0 (key =): view.zoom@B changed and its watchers were not told",
    ]);
    expect(
      statuses(watched(app, [{ ...event, after, notified: ["view.zoom@A", "view.zoom@B"] }]))
    ).toEqual(["observed"]);
  });

  it("is read back from JSON, and a wrong instance is refused with one error", () => {
    const { app, event } = zoomed();
    const trace = [{ ...event, notified: ["view.zoom@A", "doc.selection"] }];
    expect(roundTrip(app.model, trace)[0].notified).toEqual(["view.zoom@A", "doc.selection"]);
    const json = traceToJSON(trace);
    for (const bad of ["view.zoom@Z", "doc.selection@A", "view.zoom@"]) {
      const problems = jsonProblems(app.model, {
        ...json,
        events: [{ ...json.events[0], notified: [bad] }],
      });
      expect(problems, bad).toHaveLength(1);
      expect(problems[0], bad).toMatch(/notified/);
    }
  });
});

describe("the mock host's own notification of an instance term", () => {
  /** The split app whose zoom tool tells the watchers of the zoom through the host. */
  function told(honest: boolean) {
    const { app, doc } = makeSplitApp({ honest });
    const view = doc.view.bind(doc);
    doc.view = () => {
      app.notify(V.zoom);
      return view();
    };
    const binding = app.model.bindings.get(V.zoom)!;
    app.model.bindings.set(V.zoom, { ...binding, watched: true });
    app.pressKey("=");
    return app as App<unknown>;
  }

  it("names the instance in use, so an honest zoom is observed", () => {
    const app = told(true);
    expect(app.trace.at(-1)!.notified).toEqual(["view.zoom@A"]);
    expect(statuses(watched(app, app.trace))).toEqual(["observed"]);
  });

  it("does not cover a zoom written to the other instance", () => {
    const app = told(false);
    expect(watched(app, app.trace).map(line)).toEqual([
      "conformance.watched violated state: input 0 (key =): view.zoom@B changed and its watchers were not told",
    ]);
  });
});
