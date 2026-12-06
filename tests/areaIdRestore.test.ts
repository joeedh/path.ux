import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { UIBase } from "../scripts/core/ui_base";
import { Area, contextWrangler } from "../scripts/screen/ScreenArea";

// An editor's area id restored from a saved file must not be handed out again to a new editor

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

class IdEditor extends Area {
  static define() {
    return { tagname: "test-area-id-editor-x", areaname: "test_area_id", uiname: "Area Id" };
  }
}
Area.register(IdEditor);

afterAll(() => Area.unregister(IdEditor));

const make = () => UIBase.createElement("test-area-id-editor-x") as IdEditor;

describe("a restored area id", () => {
  test("loadData moves the id generator past it", () => {
    // the id a file saved in a longer session carries, ahead of this session's generator
    const saved = contextWrangler.idgen + 5;
    const loaded = make().loadData({ _area_id: saved });

    const fresh = [1, 2, 3, 4, 5, 6].map(make).map((area) => area._area_id);
    expect(loaded._area_id).toBe(saved);
    expect(fresh).not.toContain(saved);
  });

  test("loadJSON moves the id generator past it", () => {
    const saved = contextWrangler.idgen + 5;
    const loaded = make();
    loaded.loadJSON({ ...make().toJSON(), _area_id: saved });

    const fresh = [1, 2, 3, 4, 5, 6].map(make).map((area) => area._area_id);
    expect(loaded._area_id).toBe(saved);
    expect(fresh).not.toContain(saved);
  });

  test("a restored id behind the generator leaves it where it was", () => {
    const before = contextWrangler.idgen;
    make().loadData({ _area_id: 0 });
    expect(contextWrangler.idgen).toBe(before + 1);
  });
});
