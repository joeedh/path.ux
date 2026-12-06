import { describe, expect, test } from "vitest";

import { notifiedTerms } from "../../scripts/uxadapter/recorder";
import { stateKey } from "../../scripts/uxadapter/recorder_state";
import { Model } from "../../scripts/uxmodel/model";
import { state } from "../../scripts/uxmodel/predicate";
import { type TraceState } from "../../scripts/uxmodel/trace";
import { num } from "../../scripts/uxmodel/types";

// The recorder's parts that need no page: which terms a change notification reaches, and when
// two states are one

describe("the terms a change notification reaches", () => {
  const model = new Model();
  for (const term of [
    state("canvases[n].zoom", num, { instanceOf: "canvas" }),
    state("canvases[n].panX", num, { instanceOf: "canvas" }),
    state("doc.width", num),
    state("doc.widthScale", num),
  ]) {
    model.addTerm(term);
  }
  const open = new Map([["canvas", [3, 7]]]);

  test("a path reaches the terms on its subtree and above it", () => {
    expect(notifiedTerms(model, "doc.width")).toEqual(["doc.width"]);
    expect(notifiedTerms(model, "doc")).toEqual(["doc.width", "doc.widthScale"]);
  });

  test("a term of an instance is named with the instance the path's member key names", () => {
    expect(notifiedTerms(model, "canvases[3]", undefined, open)).toEqual([
      "canvases[n].zoom@canvas#3",
      "canvases[n].panX@canvas#3",
    ]);
    expect(notifiedTerms(model, "/canvases[7].zoom", undefined, open)).toEqual([
      "canvases[n].zoom@canvas#7",
    ]);
  });

  test("with no member named, a term of an instance is named for every open instance", () => {
    expect(notifiedTerms(model, "canvases", undefined, open)).toEqual([
      "canvases[n].zoom@canvas#3",
      "canvases[n].zoom@canvas#7",
      "canvases[n].panX@canvas#3",
      "canvases[n].panX@canvas#7",
    ]);
    expect(notifiedTerms(model, undefined, "zoom", open)).toEqual([
      "canvases[n].zoom@canvas#3",
      "canvases[n].zoom@canvas#7",
    ]);
    expect(notifiedTerms(model, undefined, undefined, open)).toHaveLength(6);
  });
});

describe("a trace state's key", () => {
  const width = state("doc.width", num);
  const of = (value: unknown, pending?: string[]): TraceState => ({
    values : new Map([[width, value]]),
    enabled: new Map([["app.undo()", true]]),
    ...(pending === undefined ? {} : { pending: new Set(pending) }),
  });

  test("two states that hold the same facts share a key, and any difference parts them", () => {
    expect(stateKey(of(1))).toBe(stateKey(of(1)));
    expect(stateKey(of(1))).not.toBe(stateKey(of(2)));
    expect(stateKey(of(new Set([1, 2])))).not.toBe(stateKey(of([1, 2])));
    expect(stateKey(of(1, ["shape.paste()"]))).not.toBe(stateKey(of(1)));
    expect(stateKey(of(NaN))).toBe(stateKey(of(NaN)));
  });
});
