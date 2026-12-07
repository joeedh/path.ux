import { type Page } from "@playwright/test";

import { docToPage, openApp, test } from "./app";

// Design 4.4's speed check: a blur stroke of radius 100 at the default spacing on the
// default 1024 × 768 document, against a target of 30 frames a second. It measures rather
// than asserts, so it runs only when MEASURE_BLUR=1. Run `pnpm run build` first

test.skip(!process.env.MEASURE_BLUR, "set MEASURE_BLUR=1 to measure the blur stroke");

type SpeedWindow = {
  C: {
    tools: {
      brushes: { id: number; type: number; radius: number; spacing: number; strength: number }[];
      activeBrush: number;
    };
    toolstack: { cur: number; [i: number]: { on_pointermove(e: PointerEvent): void } };
    doc: { active: { pixels: Uint8ClampedArray } };
  };
  __frames: number[];
  __recording: number;
  __moveMs: number[];
};

/** Makes the brush of `type` active, at radius 100 and full strength. */
function useBrush(page: Page, type: number) {
  return page.evaluate((type) => {
    const tools = (window as unknown as SpeedWindow).C.tools;
    const brush = tools.brushes.find((b) => b.type === type)!;
    brush.radius = 100;
    brush.strength = 1;
    tools.activeBrush = brush.id;
    return brush.spacing;
  }, type);
}

/**
 * Drags across the document in moves of `stepPx` document pixels. Records every frame, and
 * times the stroke's own `on_pointermove`, wrapped on the op at the head of the toolstack.
 */
async function measuredDrag(page: Page, stepPx: number) {
  await page.evaluate(() => {
    const w = window as unknown as SpeedWindow;
    w.__frames = [];
    w.__moveMs = [];
    // a new number each drag, so the last drag's pending frame callback stops itself
    const recording = (w.__recording = (w.__recording ?? 0) + 1);
    const tick = (t: number) => {
      if (w.__recording === recording) {
        w.__frames.push(t);
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });

  const y = 384;
  const start = await docToPage(page, 100, y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.waitForFunction(() => {
    const w = window as unknown as SpeedWindow;
    const op = w.C.toolstack[w.C.toolstack.cur];
    if (!op) {
      return false;
    }
    const move = op.on_pointermove.bind(op);
    op.on_pointermove = (e: PointerEvent) => {
      const t0 = performance.now();
      move(e);
      w.__moveMs.push(performance.now() - t0);
    };
    return true;
  });
  for (let x = 100 + stepPx; x <= 924; x += stepPx) {
    const at = await docToPage(page, x, y);
    await page.mouse.move(at.x, at.y);
  }
  await page.mouse.up();

  const { frames, moveMs } = await page.evaluate(
    () =>
      new Promise<{ frames: number[]; moveMs: number[] }>((resolve) =>
        requestAnimationFrame(() => {
          const w = window as unknown as SpeedWindow;
          w.__recording++;
          resolve({ frames: w.__frames, moveMs: w.__moveMs });
        })
      )
  );

  const gaps = frames.slice(1).map((t, i) => t - frames[i]);
  const elapsed = frames[frames.length - 1] - frames[0];
  const sorted = moveMs.slice().sort((a, b) => a - b);
  return {
    frames    : frames.length,
    fps       : (1000 * (frames.length - 1)) / elapsed,
    worstMs   : Math.max(...gaps),
    moves     : moveMs.length,
    moveMedian: sorted[Math.floor(sorted.length / 2)],
    moveWorst : sorted[sorted.length - 1],
  };
}

test("blur stroke speed, radius 100, default spacing, 1024 × 768", async ({ page }) => {
  await openApp(page);

  for (const [name, type] of [
    ["draw", 0],
    ["blur", 1],
  ] as const) {
    const spacing = await useBrush(page, type);
    const step = spacing * 2 * 100;
    for (const stepPx of [step, step / 2]) {
      const r = await measuredDrag(page, stepPx);
      // the measurement is the result, shown by the reporter rather than logged
      test.info().annotations.push({
        type       : "measurement",
        description:
          `${name}: moves of ${stepPx} px (${(stepPx / step).toFixed(1)} dab each), ` +
          `${r.moves} moves, handler median ${r.moveMedian.toFixed(1)} ms, worst ${r.moveWorst.toFixed(1)} ms; ` +
          `${r.frames} frames, ${r.fps.toFixed(1)} fps, worst frame ${r.worstMs.toFixed(1)} ms`,
      });
    }
  }
});
