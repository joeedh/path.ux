import { type Page } from "@playwright/test";

import { PLAYWRIGHT_HOST } from "../location";
import { expect, nextFrames, test } from "./app";
import { gotoApp } from "./spec_traces";
import { checkClaims, readModel } from "../uxmodel/harness";

// The checker's static tier, run here in Node on the schema the paint app emits. Only the
// findings that judge a claim's bindings are asserted; the other rules' results belong to the
// step that sorts them. Run `pnpm run build` first

const READER_PAGE = `${PLAYWRIGHT_HOST}/paint/uxmodel/index.html`;

type ReaderWindow = {
  C: { screen?: { sareas: { area?: { view?: { canvas: HTMLCanvasElement } } }[] } };
};

/** The binding findings expected not to be proved, by rule and subject, each with its reason. */
const EXPECTED: Record<string, string> = {};

async function openReader(page: Page) {
  await gotoApp(page, READER_PAGE);
  await page.waitForFunction(() =>
    (window as unknown as Partial<ReaderWindow>).C?.screen?.sareas.some(
      (s) => s.area?.view?.canvas.width
    )
  );
  await nextFrames(page);
}

test("the paint app's claims hold their bindings under the checker's static rules", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await openReader(page);
  const output = await readModel(page, { url: READER_PAGE, read: "readPaintModel" });
  expect(output.problems).toEqual([]);

  const { model, notProved } = checkClaims(output, { name: "paint" });
  expect(model.problems).toEqual([]);
  expect(model.formProblems).toEqual([]);
  expect(model.withdrawn).toEqual([]);
  expect(model.implementations.map((i) => `${i.protocol.name}@${i.scope}`)).toEqual([
    "Selection@paint_canvas",
    "Selection@paint_layers",
  ]);
  expect(notProved).toEqual(Object.keys(EXPECTED).sort());
});
