import { expect, test } from "vitest";

import { getWebFilters } from "../scripts/platforms/web/web_api";

// The web platform takes a filter in either shape the other platforms take

test("a full filter becomes a picker type with its own mime", () => {
  expect(getWebFilters([{ name: "Picture", mime: "image/png", extensions: ["png"] }])).toEqual([
    { description: "Picture", accept: { "image/png": [".png"] } },
  ]);
});

test("a bare extension list is taken as a filter too, rather than throwing", () => {
  const types = getWebFilters([["pxpaint", ".bak"]]);

  expect(types).toHaveLength(1);
  expect(Object.values(types[0].accept)[0]).toEqual([".pxpaint", ".bak"]);
});
