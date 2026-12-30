import cconst from "../../config/const";
import * as math from "../../path-controller/util/math";
import * as util from "../../path-controller/util/util";
import { Vector2 } from "../../path-controller/util/vectormath";
import type { Screen } from "../FrameManager";
import { AreaFlags, type ScreenAreaAny } from "../ScreenArea";

type AnyScreen = Screen<any, any>;

/** The bounds of the verts, which are also stored on the screen if `save` is set. */
export function recalcAABB(screen: AnyScreen, save: boolean) {
  const mm = new math.MinMax(2);

  for (const v of screen.screenverts) {
    mm.minmax(v);
  }

  if (save) {
    screen._aabb[0].load(mm.min as unknown as number[]);
    screen._aabb[1].load(mm.max as unknown as number[]);
  }

  return [new Vector2(mm.min as unknown as number[]), new Vector2(mm.max as unknown as number[])];
}

export function checkAreaConstraint(screen: AnyScreen, sarea: ScreenAreaAny) {
  const min = sarea.minSize;
  const max = sarea.maxSize;
  let chg = 0.0;
  let mask = 0;

  const moveBorder = (sidea: number, sideb: number, dh: number) => {
    const b1 = sarea._borders[sidea];
    const b2 = sarea._borders[sideb];
    let bad = 0;

    for (let i = 0; i < 2; i++) {
      const b = i ? b2 : b1;
      let bad2 = Boolean(sarea.borderLock & (1 << (i ? sideb : sidea)));

      bad2 = bad2 || !b.movable;
      bad2 = bad2 || screen.isBorderOuter(b);

      if (bad2) bad |= 1 << i;
    }

    if (bad === 0) {
      screen.moveBorder(b1, dh * 0.5);
      screen.moveBorder(b2, -dh * 0.5);
    } else if (bad === 1) {
      screen.moveBorder(b2, -dh);
    } else if (bad === 2) {
      screen.moveBorder(b1, dh);
    } else if (bad === 3) {
      //both borders are bad, yet we need to move anyway. . .

      if (!screen.isBorderOuter(b1)) {
        screen.moveBorder(b1, dh);
      } else if (!screen.isBorderOuter(b2)) {
        screen.moveBorder(b2, -dh);
      } else {
        screen.moveBorder(b1, dh * 0.5);
        screen.moveBorder(b2, -dh * 0.5);
      }
    }
  };

  if (max[0] !== undefined && sarea.size[0] > max[0]) {
    const dh = sarea.size[0] - max[0];
    chg += Math.abs(dh);
    mask |= 1;

    moveBorder(0, 2, dh);
  }

  if (min[0] !== undefined && sarea.size[0] < min[0]) {
    const dh = min[0] - sarea.size[0];
    chg += Math.abs(dh);
    mask |= 2;

    moveBorder(2, 0, dh);
  }

  if (max[1] !== undefined && sarea.size[1] > max[1]) {
    const dh = sarea.size[1] - max[1];
    chg += Math.abs(dh);
    mask |= 4;

    moveBorder(3, 1, dh);
  }

  if (min[1] !== undefined && sarea.size[1] < min[1]) {
    const dh = min[1] - sarea.size[1];
    chg += Math.abs(dh);
    mask |= 8;

    moveBorder(1, 3, dh);
  }

  if (sarea.pos[0] + sarea.size[0] > screen.size[0]) {
    mask |= 16;
    const dh = screen.size[0] - sarea.size[0] - sarea.pos[0];

    chg += Math.abs(dh);

    if (sarea.floating) {
      sarea.pos[0] = screen.size[0] - sarea.size[0];
      sarea.loadFromPosSize();
    } else {
      screen.moveBorder(sarea._borders[0], dh);
      screen.moveBorder(sarea._borders[2], dh);
    }
  }

  if (chg === 0.0) {
    return false;
  }

  return mask;
}

/** Moves borders until every tile is within its limits, or ten rounds have passed. */
export function solveAreaConstraints(screen: AnyScreen, snapArgument: boolean) {
  let repeat: boolean;
  let found = false;

  let time = util.time_ms();

  for (let i = 0; i < 10; i++) {
    repeat = false;

    for (const sarea of screen.sareas) {
      if (sarea.hidden) continue;
      // every tile gets its turn, or one that can't be satisfied would use up the iterations
      repeat = Boolean(screen.checkAreaConstraint(sarea)) || repeat;
    }

    found = found || repeat;

    if (repeat) {
      for (const sarea of screen.sareas) {
        sarea.loadFromVerts();
      }

      screen.snapScreenVerts(snapArgument);
    } else {
      break;
    }
  }

  if (found) {
    screen.snapScreenVerts(snapArgument);
    if (cconst.DEBUG.areaConstraintSolver) {
      time = util.time_ms() - time;

      console.log(`enforced area constraint ${time.toFixed(2)}ms`);
    }
    screen._recalcAABB();
    screen.setCSS();
  }
}

/** Scales the docked tiles to fill the screen, or fits the screen's size to them. */
export function snapScreenVerts(screen: AnyScreen, fitToSize: boolean) {
  function* screenverts() {
    for (const v of screen.screenverts) {
      let ok = 0;

      for (const sarea of v.sareas) {
        if (!(sarea.flag & AreaFlags.INDEPENDENT)) {
          ok = 1;
        }
      }

      if (ok) {
        yield v;
      }
    }
  }

  const mm = new math.MinMax(2);
  for (const v of screenverts()) {
    mm.minmax(v);
  }

  let min = new Vector2(mm.min);
  let max = new Vector2(mm.max);

  if (fitToSize) {
    //fit entire screen to, well, the entire screen (size)
    const vec = new Vector2(max).sub(min);
    const sz = new Vector2(screen.size);

    sz.div(vec);

    for (const v of screenverts()) {
      v.sub(min as any).mul(sz as any);
    }

    for (const v of screenverts()) {
      v[0] += screen.pos[0];
      v[1] += screen.pos[1];
    }
  } else {
    [min, max] = screen._recalcAABB();

    screen.size.load(max).sub(min);
  }

  let found = true;

  for (const sarea of screen.sareas) {
    if (sarea.hidden) continue;

    const old = new Vector2(sarea.size);
    const oldpos = new Vector2(sarea.pos);

    sarea.loadFromVerts();

    found = found || old.vectorDistance(sarea.size) > 1;
    found = found || oldpos.vectorDistance(sarea.pos) > 1;

    sarea.on_resize(old);
  }

  if (found) {
    screen._recalcAABB();
    screen.setCSS();
  }
}

/** Scales the tiles from `oldsize` to `newsize` and settles them, without calling the listeners. */
export function resizeMesh(
  screen: AnyScreen,
  oldsize: Vector2,
  newsize: Vector2 | number[],
  _set_key: boolean
) {
  if (_set_key) {
    screen._last_ckey1 = screen._calcSizeKey(
      newsize[0],
      newsize[1],
      screen.pos[0],
      screen.pos[1],
      devicePixelRatio,
      visualViewport!.scale
    );
  }

  /* A screen whose old size has a zero or non-finite axis carries no layout
     to scale; dividing through it makes every screenvert NaN, and NaN never
     washes out -- the areas stay 0x0 through every later resize. Fall back
     to 1:1 and let the constraint solver place them. */
  const axisRatio = (a: number, b: number) => (b > 0 && isFinite(a / b) ? a / b : 1);

  const ratio = [axisRatio(newsize[0], oldsize[0]), axisRatio(newsize[1], oldsize[1])];

  const offx = screen.pos[0] - screen.oldpos[0];
  const offy = screen.pos[1] - screen.oldpos[1];

  screen.oldpos.load(screen.pos);

  for (const v of screen.screenverts) {
    v[0] *= ratio[0];
    v[1] *= ratio[1];
    v[0] += offx;
    v[1] += offy;
  }

  const olds = [];

  for (const sarea of screen.sareas) {
    olds.push([sarea.size[0], sarea.size[1]]);

    sarea.loadFromVerts();
  }

  screen.size[0] = newsize[0];
  screen.size[1] = newsize[1];

  screen.snapScreenVerts();
  screen.solveAreaConstraints();
  screen._recalcAABB();

  for (const sarea of screen.sareas) {
    sarea.on_resize(sarea.size); //, olds[i]);
    sarea.setCSS();
  }

  screen.regenBorders();
  screen.setCSS();
}
