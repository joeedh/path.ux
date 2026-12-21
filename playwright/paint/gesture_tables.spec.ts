import { type Page } from "@playwright/test";

import { docToPage, drag, expect, nextFrames, test } from "./app";
import {
  expectClean,
  finish,
  merge,
  plant,
  pressDrag,
  rows,
  run,
  shapeSetup,
  startProbe,
  tableRows,
  touchScreen,
  type Finished,
} from "./gestures";
import { openReader } from "./uxmodel_states";

// Holds the canvas's gesture tables (paint/core/gestures.ts) to the running app: each gesture of
// each mode is driven with the gesture probe set, which checks every reported row against its
// table, every report against its canvas's machine, and every pointer event against the reports
// it took. Run `pnpm run build` first

/** The rows each session takes, as `machine row`; the session fails if one is not reported. */
const TAKES: Record<string, string[]> = {
  "paint: a stroke, short, and called off with Escape": [
    "canvas.paint stroke.press",
    "canvas.paint stroke.move",
    "canvas.paint stroke.release",
    "canvas.paint stroke.escape",
  ],
  "paint: a refused press, a right press and a middle-button pan": [
    "canvas.paint stroke.refused",
    "canvas.paint press.ignored",
    "canvas.paint pan.press",
    "canvas.paint pan.move",
    "canvas.paint pan.release",
  ],
  "paint: a Space pan, and one called off with Escape": [
    "canvas.paint pan.press",
    "canvas.paint pan.release",
    "canvas.paint pan.escape",
  ],
  "paint: a stroke and a Space pan, each cancelled by the touch screen": [
    "canvas.paint stroke.cancel",
    "canvas.paint pan.cancel",
  ],
  "paint: two canvases": ["canvas.paint stroke.press"],
  "shape: a pan of each kind, and a right press": [
    "canvas.shape pan.press",
    "canvas.shape pan.move",
    "canvas.shape pan.release",
    "canvas.shape pan.escape",
    "canvas.shape pan.cancel",
    "canvas.shape press.ignored",
  ],
  "shape: a shape dragged out, a click, and Escape": [
    "canvas.shape create.press",
    "canvas.shape create.move.drag",
    "canvas.shape create.release.add",
    "canvas.shape create.move.short",
    "canvas.shape create.release.none",
    "canvas.shape create.escape",
  ],
  "shape: a refused shape tool, and one cancelled by the touch screen": [
    "canvas.shape create.refused",
    "canvas.shape create.cancel",
  ],
  "shape: a click on a shape, and a drag": [
    "canvas.shape pick.press",
    "canvas.shape pick.move.short",
    "canvas.shape pick.release.click",
    "canvas.shape pick.move.drag",
    "canvas.shape pick.moving.move",
    "canvas.shape pick.moving.release",
  ],
  "shape: a pick called off with Escape, short and past the threshold": [
    "canvas.shape pick.escape",
    "canvas.shape pick.moving.escape",
  ],
  "shape: a pick released far from its press with no move between": [
    "canvas.shape pick.release.drag",
  ],
  "shape: a pick cancelled by the touch screen, short and past the threshold": [
    "canvas.shape pick.cancel",
    "canvas.shape pick.moving.cancel",
  ],
  "shape: a corner clicked, with Shift and without, and dragged": [
    "canvas.shape corner.press",
    "canvas.shape corner.move.short",
    "canvas.shape corner.release.none",
    "canvas.shape corner.release.click",
    "canvas.shape corner.move.drag",
    "canvas.shape corner.moving.move",
    "canvas.shape corner.moving.release",
  ],
  "shape: a corner called off with Escape, and one released far from its press": [
    "canvas.shape corner.escape",
    "canvas.shape corner.moving.escape",
    "canvas.shape corner.release.drag",
  ],
  "shape: a corner cancelled by the touch screen, short and past the threshold": [
    "canvas.shape corner.cancel",
    "canvas.shape corner.moving.cancel",
  ],
  "shape: boxes that miss and hit, and a click on empty canvas": [
    "canvas.shape box.press",
    "canvas.shape box.move.short",
    "canvas.shape box.move.drag",
    "canvas.shape box.release.none",
    "canvas.shape box.release.select",
  ],
  "shape: a box that clears the selection, and one with Shift that keeps it": [
    "canvas.shape box.release.select",
    "canvas.shape box.release.none",
  ],
  "shape: a box called off with Escape, and one cancelled by the touch screen": [
    "canvas.shape box.escape",
    "canvas.shape box.cancel",
  ],
  "shape: a press on canvas with a raster layer active": ["canvas.shape box.refused"],
};

/** Rows no session can take from Playwright, each with the reason. None so far. */
const UNDRIVABLE: Record<string, string> = {};

/** Checks the session `title` reported each row it claims in `TAKES`. */
function expectTakes(title: string, done: Finished) {
  const seen = new Set(rows(done));
  expect(
    TAKES[title].filter((row) => !seen.has(row)),
    title
  ).toEqual([]);
}

/** The rows the sessions reported in this run, and the sessions that ran, for the coverage test. */
const reported = new Set<string>();
const ran: string[] = [];

/** A test that names a session, holds its reports clean, and checks the rows it claims. */
function session(title: string, body: (page: Page) => Promise<Finished>) {
  test(title, async ({ page }) => {
    await openReader(page);
    const done = await body(page);
    expectClean(done);
    expectTakes(title, done);
    rows(done).forEach((row) => reported.add(row));
    ran.push(title);
  });
}

/** Presses Space over the canvas at `at`, so that the canvas hears it. */
async function holdSpace(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Space");
}

/** Splits the canvas, and waits for both halves to draw. */
async function splitCanvas(page: Page) {
  await page.evaluate(() => {
    type Area = { constructor: { define(): { areaname: string } } };
    const C = (
      window as unknown as {
        C: {
          screen: { sareas: { area?: Area }[]; splitArea(s: unknown, t: number, h: boolean): void };
        };
      }
    ).C;
    const sarea = C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!;
    C.screen.splitArea(sarea, 0.5, false);
  });
  await page.waitForFunction(() => {
    type Area = {
      constructor: { define(): { areaname: string } };
      view?: { canvas: HTMLCanvasElement };
    };
    const C = (window as unknown as { C: { screen: { sareas: { area?: Area }[] } } }).C;
    return (
      C.screen.sareas.filter(
        (s) =>
          s.area?.constructor.define().areaname === "paint_canvas" &&
          (s.area.view?.canvas.width ?? 0) > 1
      ).length === 2
    );
  });
  await nextFrames(page);
}

// the sessions run in order in one worker, so the coverage test after them sees every row they
// reported; run alone, it fails on the sessions that did not run
test.describe("the sessions, and the rows they took", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(() => {
    reported.clear();
    ran.length = 0;
  });

  test.describe("the paint mode's table", () => {
    session("paint: a stroke, short, and called off with Escape", async (page) => {
      await startProbe(page);
      const at = await docToPage(page, 300, 300);

      await pressDrag(page, at, 120);
      await page.mouse.move(at.x, at.y + 80);
      await page.mouse.down();
      await page.mouse.up();
      await page.mouse.down();
      await page.mouse.move(at.x + 60, at.y + 80);
      await page.keyboard.press("a");
      await page.keyboard.press("Escape");
      await page.mouse.up();

      const done = await finish(page);
      const seen = rows(done);
      expect(seen.filter((r) => r === "canvas.paint stroke.press")).toHaveLength(3);
      expect(seen).toContain("canvas.paint held key:a");
      // the mouse-up after Escape reaches no machine, since the stroke has ended
      expect(seen.at(-1)).toBe("canvas.paint stroke.escape");
      return done;
    });

    session("paint: a refused press, a right press and a middle-button pan", async (page) => {
      await run(page, "layer.add(type='VECTOR')");
      await startProbe(page);
      const at = await docToPage(page, 300, 300);

      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.up();
      await page.mouse.down({ button: "right" });
      await page.mouse.up({ button: "right" });
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(at.x + 40, at.y + 20);
      await page.mouse.up({ button: "middle" });

      const done = await finish(page);
      expect(rows(done)).toEqual(
        TAKES["paint: a refused press, a right press and a middle-button pan"]
      );
      expect(done.records[1].report.facts["pointer.button"]).toBe("other");
      return done;
    });

    session("paint: a Space pan, and one called off with Escape", async (page) => {
      await startProbe(page);
      const at = await docToPage(page, 400, 400);

      await holdSpace(page, at);
      await pressDrag(page, at, 80);
      await page.mouse.down();
      await page.mouse.move(at.x + 30, at.y);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.keyboard.up("Space");

      const done = await finish(page);
      expect(rows(done).filter((r) => r === "canvas.paint pan.press")).toHaveLength(2);
      expect(done.records[0].report.facts["pointer.space"]).toBe(true);
      return done;
    });

    session("paint: a stroke and a Space pan, each cancelled by the touch screen", async (page) => {
      const touch = await touchScreen(page);
      await startProbe(page);
      const at = await docToPage(page, 300, 300);

      await touch.start(at);
      await touch.move({ x: at.x + 20, y: at.y });
      await touch.cancel();
      await holdSpace(page, at);
      await touch.start(at);
      await touch.move({ x: at.x + 20, y: at.y });
      await touch.cancel();
      await page.keyboard.up("Space");

      const done = await finish(page);
      expect(rows(done)).toEqual([
        "canvas.paint stroke.press",
        "canvas.paint stroke.move",
        "canvas.paint stroke.cancel",
        "canvas.paint pan.press",
        "canvas.paint pan.move",
        "canvas.paint pan.cancel",
      ]);
      return done;
    });

    session("paint: two canvases", async (page) => {
      await splitCanvas(page);
      await startProbe(page);

      await drag(page, await docToPage(page, 300, 300, 0), await docToPage(page, 400, 300, 0));
      await drag(page, await docToPage(page, 300, 300, 1), await docToPage(page, 400, 300, 1));

      const done = await finish(page);
      // each canvas's reports carry the Area id of the canvas the session pressed
      expect(done.areas).toHaveLength(2);
      const strokes = done.records.filter((r) => r.report.row?.startsWith("stroke."));
      const half = strokes.findIndex((r) => r.report.row === "stroke.release") + 1;
      expect(strokes.slice(0, half).map((r) => r.report.instance)).toEqual(
        Array(half).fill(done.areas[0])
      );
      expect(strokes.slice(half).map((r) => r.report.instance)).toEqual(
        Array(strokes.length - half).fill(done.areas[1])
      );
      return done;
    });
  });

  test.describe("the shape mode's table", () => {
    session("shape: a pan of each kind, and a right press", async (page) => {
      await shapeSetup(page);
      const touch = await touchScreen(page);
      await startProbe(page);
      const at = await docToPage(page, 400, 400);

      await page.mouse.move(at.x, at.y);
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(at.x + 40, at.y + 20);
      await page.mouse.up({ button: "middle" });
      await page.mouse.down({ button: "right" });
      await page.mouse.up({ button: "right" });
      await holdSpace(page, at);
      await page.mouse.down();
      await page.mouse.move(at.x + 30, at.y);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await touch.start(at);
      await touch.move({ x: at.x + 20, y: at.y });
      await touch.cancel();
      await page.keyboard.up("Space");

      return finish(page);
    });

    session("shape: a shape dragged out, a click, and Escape", async (page) => {
      await shapeSetup(page);
      await run(page, "toolmode.set_shape_tool(tool='RECT')");
      await startProbe(page);
      const at = await docToPage(page, 500, 400);

      await pressDrag(page, at, 100);
      await page.mouse.move(at.x, at.y + 150);
      await page.mouse.down();
      await page.mouse.move(at.x + 2, at.y + 150);
      await page.mouse.up();
      await page.mouse.down();
      await page.mouse.move(at.x + 60, at.y + 150);
      await page.keyboard.press("Escape");
      await page.mouse.up();

      const done = await finish(page);
      expect(rows(done).filter((r) => r === "canvas.shape create.press")).toHaveLength(3);
      return done;
    });

    session("shape: a refused shape tool, and one cancelled by the touch screen", async (page) => {
      await shapeSetup(page);
      await run(page, "toolmode.set_shape_tool(tool='RECT')");
      const touch = await touchScreen(page);
      // the app opens with one raster layer, and shapeSetup added the vector layer, now active
      const [raster, vector] = await page.evaluate(() => {
        const { doc } = (
          window as unknown as { C: { doc: { activeLayer: number; layers: { id: number }[] } } }
        ).C;
        return [doc.layers.find((l) => l.id !== doc.activeLayer)!.id, doc.activeLayer];
      });
      await run(page, `layer.set_active(id=${raster})`);
      await startProbe(page);
      const at = await docToPage(page, 500, 400);

      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.up();
      const refused = await finish(page);
      await run(page, `layer.set_active(id=${vector})`);
      await startProbe(page);
      await touch.start(at);
      await touch.move({ x: at.x + 40, y: at.y + 40 });
      await touch.cancel();

      const done = merge(refused, await finish(page));
      expect(rows(done)).toEqual([
        "canvas.shape create.refused",
        "canvas.shape create.press",
        "canvas.shape create.move.drag",
        "canvas.shape create.cancel",
      ]);
      return done;
    });

    session("shape: a click on a shape, and a drag", async (page) => {
      await shapeSetup(page);
      await startProbe(page);
      const on = await docToPage(page, 100, 150);

      await page.mouse.move(on.x, on.y);
      await page.mouse.down();
      await page.mouse.move(on.x + 2, on.y);
      await page.mouse.up();
      await pressDrag(page, { x: on.x + 2, y: on.y }, 60);

      const done = await finish(page);
      expect(rows(done)).toEqual([
        "canvas.shape pick.press",
        "canvas.shape pick.move.short",
        "canvas.shape pick.release.click",
        "canvas.shape pick.press",
        "canvas.shape pick.move.drag",
        "canvas.shape pick.moving.move",
        "canvas.shape pick.moving.move",
        "canvas.shape pick.moving.move",
        "canvas.shape pick.moving.release",
      ]);
      expect(done.records[0].report.facts["pointer.target"]).toBe("shape");
      return done;
    });

    session("shape: a pick called off with Escape, short and past the threshold", async (page) => {
      await shapeSetup(page);
      await startProbe(page);
      const on = await docToPage(page, 100, 150);

      await page.mouse.move(on.x, on.y);
      await page.mouse.down();
      await page.mouse.move(on.x + 1, on.y);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.mouse.move(on.x, on.y);
      await page.mouse.down();
      await page.mouse.move(on.x + 40, on.y);
      await page.keyboard.press("Escape");
      await page.mouse.up();

      const done = await finish(page);
      expect(rows(done)).toEqual([
        "canvas.shape pick.press",
        "canvas.shape pick.move.short",
        "canvas.shape pick.escape",
        "canvas.shape pick.press",
        "canvas.shape pick.move.drag",
        "canvas.shape pick.moving.escape",
      ]);
      return done;
    });

    session("shape: a pick released far from its press with no move between", async (page) => {
      await shapeSetup(page);
      const cdp = await page.context().newCDPSession(page);
      await startProbe(page);
      const on = await docToPage(page, 100, 150);

      await page.mouse.move(on.x, on.y);
      const button = { button: "left" as const, clickCount: 1 };
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...on, ...button });
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x   : on.x + 40,
        y   : on.y,
        ...button,
      });

      const done = await finish(page);
      expect(rows(done)).toEqual(["canvas.shape pick.press", "canvas.shape pick.release.drag"]);
      return done;
    });

    session(
      "shape: a pick cancelled by the touch screen, short and past the threshold",
      async (page) => {
        await shapeSetup(page);
        const touch = await touchScreen(page);
        await startProbe(page);
        const on = await docToPage(page, 100, 150);

        await touch.start(on);
        await touch.cancel();
        await touch.start(on);
        await touch.move({ x: on.x + 40, y: on.y });
        await touch.cancel();

        const done = await finish(page);
        expect(rows(done)).toEqual([
          "canvas.shape pick.press",
          "canvas.shape pick.cancel",
          "canvas.shape pick.press",
          "canvas.shape pick.move.drag",
          "canvas.shape pick.moving.cancel",
        ]);
        return done;
      }
    );

    session("shape: a corner clicked, with Shift and without, and dragged", async (page) => {
      await shapeSetup(page);
      await run(page, "shape.select_all()");
      await startProbe(page);
      const corner = await docToPage(page, 200, 200);
      // outside the shape, past the select tool's own reach of it, and still on the corner
      const off = { x: corner.x + 5, y: corner.y + 5 };

      await page.keyboard.down("Shift");
      await page.mouse.move(off.x, off.y);
      await page.mouse.down();
      await page.mouse.move(off.x + 1, off.y);
      await page.mouse.up();
      await page.keyboard.up("Shift");
      await page.mouse.move(corner.x, corner.y);
      await page.mouse.down();
      await page.mouse.up();
      await pressDrag(page, corner, 60);

      const done = await finish(page);
      expect(rows(done)).toEqual([
        "canvas.shape corner.press",
        "canvas.shape corner.move.short",
        "canvas.shape corner.release.none",
        "canvas.shape corner.press",
        "canvas.shape corner.release.click",
        "canvas.shape corner.press",
        "canvas.shape corner.move.drag",
        "canvas.shape corner.moving.move",
        "canvas.shape corner.moving.move",
        "canvas.shape corner.moving.move",
        "canvas.shape corner.moving.release",
      ]);
      expect(done.records[0].report.facts["pointer.target"]).toBe("corner");
      expect(done.records[2].report.facts["corner.hits"]).toBe(false);
      return done;
    });

    session(
      "shape: a corner called off with Escape, and one released far from its press",
      async (page) => {
        await shapeSetup(page);
        await run(page, "shape.select_all()");
        const cdp = await page.context().newCDPSession(page);
        await startProbe(page);
        const corner = await docToPage(page, 200, 200);

        for (const by of [1, 40]) {
          await page.mouse.move(corner.x, corner.y);
          await page.mouse.down();
          await page.mouse.move(corner.x + by, corner.y);
          await page.keyboard.press("Escape");
          await page.mouse.up();
        }
        await page.mouse.move(corner.x, corner.y);
        const button = { button: "left" as const, clickCount: 1 };
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...corner, ...button });
        await cdp.send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          x   : corner.x + 40,
          y   : corner.y,
          ...button,
        });

        const done = await finish(page);
        expect(rows(done)).toEqual([
          "canvas.shape corner.press",
          "canvas.shape corner.move.short",
          "canvas.shape corner.escape",
          "canvas.shape corner.press",
          "canvas.shape corner.move.drag",
          "canvas.shape corner.moving.escape",
          "canvas.shape corner.press",
          "canvas.shape corner.release.drag",
        ]);
        return done;
      }
    );

    session(
      "shape: a corner cancelled by the touch screen, short and past the threshold",
      async (page) => {
        await shapeSetup(page);
        await run(page, "shape.select_all()");
        const touch = await touchScreen(page);
        await startProbe(page);
        const corner = await docToPage(page, 200, 200);

        await touch.start(corner);
        await touch.cancel();
        await touch.start(corner);
        await touch.move({ x: corner.x + 40, y: corner.y });
        await touch.cancel();

        const done = await finish(page);
        expect(rows(done)).toEqual([
          "canvas.shape corner.press",
          "canvas.shape corner.cancel",
          "canvas.shape corner.press",
          "canvas.shape corner.move.drag",
          "canvas.shape corner.moving.cancel",
        ]);
        return done;
      }
    );

    session("shape: boxes that miss and hit, and a click on empty canvas", async (page) => {
      await shapeSetup(page);
      await startProbe(page);
      const empty = await docToPage(page, 50, 50);

      await page.mouse.move(empty.x, empty.y);
      await page.mouse.down();
      await page.mouse.move(empty.x + 1, empty.y);
      await page.mouse.up();
      await pressDrag(page, empty, (await docToPage(page, 150, 50)).x - empty.x);
      // the box missed the shape, which lies lower; a second box from below reaches it
      const below = await docToPage(page, 50, 120);
      await pressDrag(page, below, (await docToPage(page, 150, 120)).x - below.x);

      const done = await finish(page);
      expect(rows(done).filter((r) => r.includes("release"))).toEqual([
        "canvas.shape box.release.none",
        "canvas.shape box.release.none",
        "canvas.shape box.release.select",
      ]);
      expect(done.records.at(-1)!.report.facts["box.hits"]).toBe(true);
      return done;
    });

    session(
      "shape: a box that clears the selection, and one with Shift that keeps it",
      async (page) => {
        await shapeSetup(page);
        const empty = await docToPage(page, 50, 50);
        const far = (await docToPage(page, 90, 50)).x - empty.x;

        await run(page, "shape.select_all()");
        await startProbe(page);
        await pressDrag(page, empty, far);
        const plain = await finish(page);
        const cleared = await page.evaluate(
          () =>
            (window as unknown as { C: { doc: { selection: number[] } } }).C.doc.selection.length
        );
        await run(page, "shape.select_all()");
        await startProbe(page);
        await page.keyboard.down("Shift");
        await pressDrag(page, empty, far);
        await page.keyboard.up("Shift");

        const done = merge(plain, await finish(page));
        // no hits and no Shift: the box selects nothing, so the selection is cleared
        expect(cleared).toBe(0);
        expect(rows(done).filter((r) => r.includes("release"))).toEqual([
          "canvas.shape box.release.select",
          "canvas.shape box.release.none",
        ]);
        expect(done.records.at(-1)!.report.facts).toMatchObject({
          "box.hits"     : false,
          "pointer.shift": true,
        });
        return done;
      }
    );

    session(
      "shape: a box called off with Escape, and one cancelled by the touch screen",
      async (page) => {
        await shapeSetup(page);
        const touch = await touchScreen(page);
        await startProbe(page);
        const empty = await docToPage(page, 50, 50);

        await page.mouse.move(empty.x, empty.y);
        await page.mouse.down();
        await page.mouse.move(empty.x + 40, empty.y);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await touch.start(empty);
        await touch.move({ x: empty.x + 40, y: empty.y });
        await touch.cancel();

        const done = await finish(page);
        expect(rows(done)).toEqual([
          "canvas.shape box.press",
          "canvas.shape box.move.drag",
          "canvas.shape box.escape",
          "canvas.shape box.press",
          "canvas.shape box.move.drag",
          "canvas.shape box.cancel",
        ]);
        return done;
      }
    );

    session("shape: a press on canvas with a raster layer active", async (page) => {
      await run(page, "toolmode.set(mode='SHAPE')");
      await startProbe(page);
      const at = await docToPage(page, 300, 300);

      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.up();

      const done = await finish(page);
      expect(rows(done)).toEqual(["canvas.shape box.refused"]);
      return done;
    });
  });

  test("every row of both tables was reported by a session, or named as one no session can take", async ({
    page,
  }) => {
    await openReader(page);
    const all = await tableRows(page);
    expect.soft(ran).toEqual(Object.keys(TAKES));
    const taken = new Set([...reported].filter((row) => !row.includes(" held ")));
    expect(all.filter((row) => !taken.has(row) && !(row in UNDRIVABLE))).toEqual([]);
    // and no session reported, or claims, a row the tables do not have
    const claimed = [...taken, ...Object.values(TAKES).flat(), ...Object.keys(UNDRIVABLE)];
    expect(claimed.filter((row) => !all.includes(row))).toEqual([]);
  });
});

test.describe("errors planted in the tables, the facts or the reports are caught", () => {
  test("a row whose target state is wrong", async ({ page }) => {
    await openReader(page);
    await plant(page, "target");
    await startProbe(page);
    await pressDrag(page, await docToPage(page, 300, 300), 60);

    const done = await finish(page);
    expect(done.end).toEqual([
      expect.stringMatching(/ended in stroking, where stroke.release left it/),
    ]);
  });

  test("a row reported from a state it does not leave", async ({ page }) => {
    await openReader(page);
    await plant(page, "from");
    await startProbe(page);
    await pressDrag(page, await docToPage(page, 300, 300), 60);

    const done = await finish(page);
    expect(done.records.flatMap((r) => r.problems)).toContain(
      "stroke.move leaves panning, and the machine was in stroking"
    );
  });

  test("a fact computed wrongly", async ({ page }) => {
    await openReader(page);
    await shapeSetup(page);
    await plant(page, "fact");
    await startProbe(page);
    const below = await docToPage(page, 50, 120);
    await pressDrag(page, below, (await docToPage(page, 150, 120)).x - below.x);

    const done = await finish(page);
    expect(done.records.flatMap((r) => r.problems)).toEqual([
      expect.stringMatching(/^box.release.select: the guard does not hold on .*"box.hits":false/),
    ]);
  });

  test("a stroke's moves not reported", async ({ page }) => {
    await openReader(page);
    await plant(page, "silent");
    await startProbe(page);
    await pressDrag(page, await docToPage(page, 300, 300), 60, 3);

    const done = await finish(page);
    expect(rows(done)).toEqual(["canvas.paint stroke.press", "canvas.paint stroke.release"]);
    expect(done.records.flatMap((r) => r.problems)).toEqual([]);
    expect(done.unaccounted).toEqual([
      expect.stringMatching(
        /a pointermove on canvas \d+ in stroking, took 0 reports and should take 1/
      ),
      expect.stringMatching(
        /a pointermove on canvas \d+ in stroking, took 0 reports and should take 1/
      ),
      expect.stringMatching(
        /a pointermove on canvas \d+ in stroking, took 0 reports and should take 1/
      ),
    ]);
  });

  test("held keys not reported during a stroke", async ({ page }) => {
    await openReader(page);
    await plant(page, "keys");
    await startProbe(page);
    const at = await docToPage(page, 300, 300);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y);
    await page.keyboard.press("a");
    await page.keyboard.press("Escape");
    await page.mouse.up();

    const done = await finish(page);
    expect(rows(done)).toEqual([
      "canvas.paint stroke.press",
      "canvas.paint stroke.move",
      "canvas.paint stroke.escape",
    ]);
    expect(done.records.flatMap((r) => r.problems)).toEqual([]);
    expect(done.unaccounted).toEqual([
      expect.stringMatching(
        /a keydown on canvas \d+ in stroking, took 0 reports and should take 1/
      ),
    ]);
  });

  test("two canvases' reports carrying each other's Area id", async ({ page }) => {
    await openReader(page);
    await splitCanvas(page);
    await plant(page, "swap");
    await startProbe(page);
    await drag(page, await docToPage(page, 300, 300, 0), await docToPage(page, 400, 300, 0));

    const done = await finish(page);
    const [a, b] = done.areas;
    expect(done.records.flatMap((r) => r.problems)).toEqual([]);
    expect(done.records.map((r) => r.report.instance)).toEqual(done.records.map(() => b));
    // the press on canvas a took no report there, and every report on b came after an input on a
    expect(done.unaccounted.filter((u) => u.includes(`on canvas ${a} in`))).toEqual([
      expect.stringMatching(
        /a pointerdown on canvas \d+ in idle, took 0 reports and should take 1/
      ),
    ]);
    expect(done.unaccounted.filter((u) => u.includes(`on canvas ${b} came after`))).toHaveLength(
      done.records.length
    );
  });

  test("a guard widened past what the app does", async ({ page }) => {
    await openReader(page);
    await shapeSetup(page);
    await plant(page, "widen");
    const empty = await docToPage(page, 50, 50);
    await run(page, "shape.select_all()");
    await startProbe(page);
    await page.keyboard.down("Shift");
    await pressDrag(page, empty, (await docToPage(page, 90, 50)).x - empty.x);
    await page.keyboard.up("Shift");

    const done = await finish(page);
    expect(done.records.flatMap((r) => r.problems)).toEqual([
      "box.release.none was taken, and the earlier row box.release.select matches",
    ]);
  });
});
