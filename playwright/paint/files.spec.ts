import { type Page } from "@playwright/test";

import {
  docToPage,
  drag,
  expect,
  memoryPickers,
  nextFrames,
  openApp,
  test,
  type MemoryFiles,
} from "./app";

// Files end to end in Chromium: a save and an open through the browser's file pickers, which
// are replaced by ones that keep files in memory, and Export PNG. Run `pnpm run build` first

type FileWindow = MemoryFiles & {
  C: {
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
    toolstack: { length: number };
    screen: {
      sareas: { area?: CanvasLike }[];
      splitArea(sarea: unknown, t?: number, horiz?: boolean): unknown;
    };
  };
};

type CanvasLike = {
  panX: number;
  panY: number;
  zoom: number;
  view: { canvas: HTMLCanvasElement };
  constructor: { define(): { areaname: string } };
};

/**
 * Everything a file should bring back, as plain values: the document with each raster
 * layer's pixels hashed, the tool settings with each brush's falloff sampled, and every
 * canvas's view.
 */
function record(page: Page) {
  return page.evaluate(() => {
    type Rec = Record<string, unknown>;
    const C = (window as unknown as { C: Rec }).C;
    const doc = C.doc as Rec & { layers: Rec[]; background: Iterable<number> };
    const tools = C.tools as Rec & { brushes: Rec[] };
    const screen = C.screen as { sareas: { area?: CanvasLike }[] };

    const plain = (v: unknown) =>
      v && typeof v === "object" && Symbol.iterator in v ? Array.from(v as Iterable<number>) : v;
    const pick = (ob: Rec, keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, plain(ob[k])]));

    const shapeKeys = ["id", "x1", "y1", "x2", "y2", "fill", "stroke", "strokeWidth"];
    const layers = doc.layers.map((layer) => ({
      ...pick(layer, ["id", "name", "visible", "locked", "opacity"]),
      cls   : layer.constructor.name,
      // the app's own hash, RasterLayer.pixelHash
      pixels: (layer.pixelHash as (() => number) | undefined)?.call(layer),
      shapes: (layer.shapes as Rec[] | undefined)?.map((s) => ({
        ...pick(s, [...shapeKeys, "useFill", "useStroke"]),
        cls: s.constructor.name,
      })),
    }));

    const brushes = tools.brushes.map((b) => {
      const falloff = b.falloff as { evaluate(t: number): number };
      return {
        ...pick(b, ["id", "name", "type", "radius", "spacing", "strength", "color"]),
        falloff: [0, 0.25, 0.5, 0.75, 1].map((t) => falloff.evaluate(t)),
      };
    });

    const views = screen.sareas
      .map((s) => s.area)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas")
      .map((a) => ({ panX: a!.panX, panY: a!.panY, zoom: a!.zoom }));

    return {
      doc: {
        ...pick(doc, ["width", "height", "background", "activeLayer", "selection", "activeShape"]),
        layers,
      },
      tools: {
        ...pick(tools, ["mode", "activeBrush", "shapeTool", "fill", "stroke", "strokeWidth"]),
        brushes,
      },
      views,
    };
  });
}

function run(page: Page, path: string) {
  return page.evaluate((path) => {
    const C = (window as unknown as FileWindow).C;
    return C.api.execTool(C, path).then(() => undefined);
  }, path);
}

function canvasCount(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as FileWindow).C.screen.sareas.filter(
        (s) =>
          s.area?.constructor.define().areaname === "paint_canvas" && s.area.view.canvas.width > 1
      ).length
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(memoryPickers);
  await openApp(page);
});

test("a file with raster and vector layers, brushes and two canvases saves and opens whole", async ({
  page,
}) => {
  // paint on the raster layer
  await drag(page, await docToPage(page, 200, 200), await docToPage(page, 600, 300));

  // a vector layer of two shapes, one of them selected
  await run(page, "layer.add(type='VECTOR')");
  await run(page, "shape.add(type=0 x1=100 y1=100 x2=300 y2=250)");
  await run(page, "shape.add(type=1 x1=400 y1=300 x2=700 y2=500)");

  // a third brush, made a blur brush and edited, and shape mode with the ellipse tool
  await run(page, "brush.add()");
  await page.evaluate(() => {
    const C = (window as unknown as { C: { tools: Record<string, unknown> } }).C;
    const brush = C.tools.brush as { type: number; radius: number; strength: number };
    // BrushTypes.BLUR (paint/model/brush.ts)
    brush.type = 1;
    brush.radius = 33;
    brush.strength = 0.4;
  });
  await run(page, "toolmode.set_shape_tool(tool='ELLIPSE')");

  // two canvases, each with its own view
  await page.evaluate(() => {
    const C = (window as unknown as FileWindow).C;
    const sarea = C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    )!;
    C.screen.splitArea(sarea, 0.5, false);
  });
  await expect.poll(() => canvasCount(page)).toBe(2);
  await page.evaluate(() => {
    const C = (window as unknown as FileWindow).C;
    const canvases = C.screen.sareas
      .map((s) => s.area!)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas");
    canvases.forEach((a, i) => {
      a.zoom = 0.5 + i * 0.75;
      a.panX = 20 + i * 40;
      a.panY = -30 - i * 15;
    });
  });

  const before = await record(page);
  expect(before.doc.layers).toHaveLength(2);
  expect(typeof before.doc.layers[0].pixels).toBe("number");
  expect(before.tools.brushes).toHaveLength(3);
  expect(before.views).toHaveLength(2);

  await run(page, "app.save()");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as FileWindow).__files.size))
    .toBe(1);

  // a new document, and different views, so the open has everything to bring back
  await run(page, "app.new()");
  await page.evaluate(() => {
    for (const s of (window as unknown as FileWindow).C.screen.sareas) {
      if (s.area?.constructor.define().areaname === "paint_canvas") {
        s.area.zoom = 1;
        s.area.panX = s.area.panY = 0;
      }
    }
  });
  expect(await record(page)).not.toEqual(before);

  await run(page, "app.open()");
  await expect.poll(() => record(page)).toEqual(before);
  await expect.poll(() => canvasCount(page)).toBe(2);
  expect(await page.evaluate(() => (window as unknown as FileWindow).C.toolstack.length)).toBe(0);
});

test("Export PNG writes the visible layers at the document's size, in order and opacity", async ({
  page,
}) => {
  /** A new vector layer holding one rectangle filled with `fill`, through the data API. */
  async function layerWithRect(corners: number[], fill: number[]) {
    await run(page, "layer.add(type='VECTOR')");
    const [x1, y1, x2, y2] = corners;
    await run(page, `shape.add(type=0 x1=${x1} y1=${y1} x2=${x2} y2=${y2})`);
    // a toolpath's shape has the op's own style, so the fill is set through its datapath
    await page.evaluate((fill) => {
      const C = (window as unknown as { C: Record<string, unknown> }).C as {
        doc: { activeShape: number };
        api: { setValue(ctx: unknown, path: string, value: number[]): void };
      };
      C.api.setValue(C, `doc.shapes[${C.doc.activeShape}].fill`, fill);
    }, fill);
  }

  /** Sets a field of the active layer, as the Layers editor's controls would. */
  function setActiveLayer(field: "visible" | "opacity", value: boolean | number) {
    return page.evaluate(
      ([field, value]) => {
        const C = (window as unknown as { C: Record<string, unknown> }).C as {
          doc: { activeLayer: number };
          api: { setValue(ctx: unknown, path: string, value: unknown): void };
        };
        C.api.setValue(C, `doc.layers[${C.doc.activeLayer}].${field}`, value);
      },
      [field, value] as const
    );
  }

  // red under blue where they overlap; green on a hidden layer; black at half opacity
  await layerWithRect([100, 100, 300, 250], [1, 0, 0, 1]);
  await layerWithRect([200, 100, 400, 250], [0, 0, 1, 1]);
  await layerWithRect([500, 500, 600, 600], [0, 1, 0, 1]);
  await setActiveLayer("visible", false);
  await layerWithRect([700, 100, 800, 200], [0, 0, 0, 1]);
  await setActiveLayer("opacity", 0.5);
  await page.evaluate(() => {
    (window as unknown as FileWindow).__saveName = "picture.png";
  });

  const stackLength = () =>
    page.evaluate(() => (window as unknown as FileWindow).C.toolstack.length);
  const entries = await stackLength();

  await run(page, "paint.export_png()");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as FileWindow).__files.has("picture.png")))
    .toBe(true);

  const image = await page.evaluate(async () => {
    const blob = (window as unknown as FileWindow).__files.get("picture.png")!;
    const head = Array.from(new Uint8Array(await blob.slice(0, 4).arrayBuffer()));
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext("2d")!;
    g.drawImage(bitmap, 0, 0);
    const at = (x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data);
    return {
      head,
      width  : bitmap.width,
      height : bitmap.height,
      red    : at(150, 175),
      overlap: at(250, 175),
      hidden : at(550, 550),
      half   : at(750, 150),
      corner : at(5, 5),
    };
  });

  // a PNG's signature, the document's size, and each layer as the canvas draws it
  expect(image.head).toEqual([137, 80, 78, 71]);
  expect([image.width, image.height]).toEqual([1024, 768]);
  expect(image.red).toEqual([255, 0, 0, 255]);
  expect(image.overlap).toEqual([0, 0, 255, 255]);
  expect(image.hidden).toEqual([255, 255, 255, 255]);
  // black over white at half opacity, within the rounding of compositing and encoding
  for (const channel of image.half.slice(0, 3)) {
    expect(Math.abs(channel - 128)).toBeLessThanOrEqual(3);
  }
  expect(image.corner).toEqual([255, 255, 255, 255]);

  // the export leaves the undo stack alone
  await nextFrames(page);
  expect(await stackLength()).toBe(entries);
});

// J70: pan, zoom and the layout are not unsaved work, by the owner's decision, though a save
// writes them
test("J70: a pan, a zoom and a border drag leave the picture saved, and a save still writes the view", async ({
  page,
}) => {
  const unsaved = () =>
    page.evaluate(() => {
      const C = (window as unknown as { C: { api: { getValue(c: unknown, p: string): unknown } } })
        .C;
      return C.api.getValue(C, "doc.unsaved");
    });
  expect(await unsaved()).toBe(false);

  // a pan with the middle button, and a zoom with the wheel
  const at = await docToPage(page, 300, 300);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(at.x + 40, at.y + 25, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  await page.mouse.wheel(0, -100);
  await nextFrames(page);

  // a drag of the border between two areas, an AreaResizeTool that never reaches the toolstack
  const sizes = () =>
    page.evaluate(() =>
      (window as unknown as { C: { screen: { sareas: { size: number[] }[] } } }).C.screen.sareas
        .map((s) => `${Math.round(s.size[0])}x${Math.round(s.size[1])}`)
        .join(" ")
    );
  const layout = await sizes();
  const border = await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    const inner = all(document)
      .filter((el) => el.tagName.toLowerCase() === "screenborder-x")
      .map((el) => el.getBoundingClientRect())
      .find(
        (r) =>
          r.height > r.width && r.left > 20 && r.right < window.innerWidth - 20 && r.height > 100
      );
    return inner && { x: inner.left + inner.width / 2, y: inner.top + inner.height / 2 };
  });
  expect(border).toBeDefined();
  await drag(page, border!, { x: border!.x - 30, y: border!.y });
  await nextFrames(page);
  expect(await sizes()).not.toBe(layout);

  expect(await unsaved()).toBe(false);
  const before = await record(page);
  expect(before.views[0]).not.toEqual({ panX: 0, panY: 0, zoom: 1 });

  await run(page, "app.save()");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as FileWindow).__files.size))
    .toBe(1);
  await run(page, "app.new()");
  await page.evaluate(() => {
    for (const s of (window as unknown as FileWindow).C.screen.sareas) {
      if (s.area?.constructor.define().areaname === "paint_canvas") {
        s.area.zoom = 1;
        s.area.panX = s.area.panY = 0;
      }
    }
  });
  await run(page, "app.open()");
  await expect.poll(async () => (await record(page)).views).toEqual(before.views);
});
