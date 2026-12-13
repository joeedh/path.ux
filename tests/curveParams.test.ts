import { expect, test } from "vitest";

import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import "../scripts/path-controller/curve/curve1d_all";
import { EaseCurve } from "../scripts/path-controller/curve/curve1d_anim";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";

// A generator's check is a number, 1 or 0: its check writes one and a file gives one back, so a
// new curve holds the same as one loaded from a file

const PARAMS = ["EaseCurve", "ElasticCurve", "RandCurve"];

/** Each listed generator's params, as JSON. */
function paramsOf(curve: Curve1D) {
  const json = curve.toJSON() as unknown as { generators: { type: string; params?: object }[] };
  return json.generators.filter((g) => PARAMS.includes(g.type)).map((g) => g.params);
}

test("a new curve's checks are numbers, as a loaded curve's are", () => {
  const curve = new Curve1D();
  for (const params of paramsOf(curve)) {
    for (const value of Object.values(params ?? {})) {
      expect(typeof value).toBe("number");
    }
  }

  const data: number[] = [];
  nstructjs.writeObject(data, curve);
  const loaded = nstructjs.readObject(new DataView(new Uint8Array(data).buffer), Curve1D);
  expect(paramsOf(loaded)).toEqual(paramsOf(curve));
});

test("a file that lacks a check gives its default as a number", () => {
  const ease = new EaseCurve();
  delete (ease.params as Partial<typeof ease.params>).mode_in;
  const data: number[] = [];
  nstructjs.writeObject(data, ease);
  const loaded = nstructjs.readObject(new DataView(new Uint8Array(data).buffer), EaseCurve);
  expect(loaded.params.mode_in).toBe(1);
});

test("JSON that gives a check as a boolean loads it as a number", () => {
  const ease = new EaseCurve().loadJSON({ params: { mode_in: false, mode_out: true } });
  expect(ease.params.mode_in).toBe(0);
  expect(ease.params.mode_out).toBe(1);
});
