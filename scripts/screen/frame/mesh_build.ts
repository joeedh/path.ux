import { UIBase } from "../../core/ui_base";
import * as util from "../../path-controller/util/util";
import type { Number2, Vector2 } from "../../path-controller/util/vectormath";
import type { Screen } from "../FrameManager";
import {
  ScreenBorder,
  ScreenHalfEdge,
  ScreenVert,
  type ScreenBorderAny,
} from "../FrameManager_mesh";
import type { ScreenArea, ScreenAreaAny } from "../ScreenArea";

type AnyScreen = Screen<any, any>;

/** Builds the borders and verts again from the position and size of each tile. */
export function regenBorders(screen: AnyScreen) {
  for (const b of screen.screenborders) {
    b.remove();
  }

  screen._idmap = {};
  screen.screenborders = [];
  screen._edgemap = {};
  screen._vertmap = {};
  screen.screenverts = [];

  for (const sarea of screen.sareas) {
    if (sarea.hidden) continue;

    sarea.makeBorders(screen);
  }

  for (const key in screen._edgemap) {
    const b = screen._edgemap[key];

    b.setCSS();
  }

  screen.regenBorders_stage2();
  screen._recalcAABB();

  for (const b of screen.screenborders) {
    b.outer = screen.isBorderOuter(b);
    b.movable = screen.isBorderMovable(b);
    b.setCSS();
  }

  screen.updateDebugBoxes();
}

/** Gives each border its half-edges, and says whether it can move. */
export function buildHalfEdges(screen: AnyScreen) {
  for (const b of screen.screenborders) {
    b.halfedges = [];
  }

  function has_he(border: ScreenBorder, border2: ScreenBorder, sarea: ScreenArea) {
    for (const he of border.halfedges) {
      if (border2 === he.border && sarea === he.sarea) {
        return true;
      }
    }

    return false;
  }

  for (const b1 of screen.screenborders) {
    for (const sarea of b1.sareas) {
      const he = new ScreenHalfEdge(b1, sarea);
      b1.halfedges.push(he);
    }

    const axis = b1.horiz ? 1 : 0;

    const min = Math.min(b1.v1[axis], b1.v2[axis]);
    const max = Math.max(b1.v1[axis], b1.v2[axis]);

    for (const b2 of screen.walkBorderLine(b1)) {
      if (b1 === b2) {
        continue;
      }

      let ok = b2.v1[axis] >= min && b2.v1[axis] <= max;
      ok = ok || (b2.v2[axis] >= min && b2.v2[axis] <= max);

      for (const sarea of b2.sareas) {
        const ok2 = ok && !has_he(b2, b1, sarea);
        if (ok2) {
          const he2 = new ScreenHalfEdge(b2, sarea);
          b1.halfedges.push(he2);
        }
      }
    }
  }

  for (const b of screen.screenborders) {
    let movable = true;

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    for (const sarea of b.sareas) {
      movable = movable && screen.isBorderMovable(b);
    }

    b.movable = movable;
  }
}

/** The vert at `pos`, made if the tiles there share none. A floating tile gets its own. */
export function getScreenVert(
  screen: AnyScreen,
  pos: Vector2 | number[],
  added_id: string,
  floating: boolean
) {
  const key = ScreenVert.hash(pos, added_id, screen.snapLimit);
  const shared = floating ? undefined : screen._vertmap[key];
  if (shared) {
    return shared;
  }

  const v = new ScreenVert(pos, screen.idgen++, added_id);
  screen._idmap[v._id] = v;
  screen.screenverts.push(v);

  // no other tile shares a floating tile's verts
  if (!floating) {
    v._key = key;
    screen._vertmap[key] = v;
  }
  return v;
}

/** The border between two points of `sarea`, made if there is none. */
export function getScreenBorder(
  screen: AnyScreen,
  sarea: ScreenAreaAny,
  co1: Vector2 | ScreenVert<any>,
  co2: Vector2 | ScreenVert<any>
): ScreenBorder {
  const suffix = sarea._get_v_suffix();
  const v1 = co1 instanceof ScreenVert ? co1 : screen.getScreenVert(co1, suffix, true);
  const v2 = co2 instanceof ScreenVert ? co2 : screen.getScreenVert(co2, suffix, true);
  const hash = ScreenBorder.hash(v1, v2);

  if (!(hash in screen._edgemap)) {
    const sb = (screen._edgemap[hash] = UIBase.createElement(
      "screenborder-x"
    ) as unknown as ScreenBorder);

    sb._hash = hash;
    sb.screen = screen;
    sb.v1 = v1;
    sb.v2 = v2;
    sb._id = screen.idgen++;

    v1.borders.push(sb);
    v2.borders.push(sb);

    sb.ctx = screen.ctx;

    screen.screenborders.push(sb);
    screen.appendChild(sb);

    sb.setCSS();

    screen._edgemap[hash] = sb;
    screen._idmap[sb._id] = sb;
  }

  return screen._edgemap[hash];
}

export function killScreenVertex<S extends AnyScreen>(screen: S, v: ScreenVert): S {
  screen.screenverts.remove(v);

  // the vert may have moved since it was made, and another may hold the key by now
  if (v._key !== undefined && screen._vertmap[v._key] === v) {
    delete screen._vertmap[v._key];
  }
  delete screen._idmap[v._id];

  return screen;
}

export function freeBorder(screen: AnyScreen, b: ScreenBorderAny, sarea: ScreenAreaAny) {
  if (b.sareas.includes(sarea)) {
    b.sareas.remove(sarea);
  }

  for (const border of new Set([b, ...b.halfedges.map((he) => he.border)])) {
    border.halfedges = border.halfedges.filter((he) => he.sarea !== sarea);
  }

  for (const v of [b.v1, b.v2]) {
    if (v.sareas.includes(sarea) && !v.borders.some((b2) => b2.sareas.includes(sarea))) {
      v.sareas.remove(sarea);
    }
  }

  if (b.sareas.length === 0) {
    screen.killBorder(b);
  }
}

export function killBorder<S extends AnyScreen>(screen: S, b: ScreenBorder): S | undefined {
  if (!screen.screenborders.includes(b)) {
    b.remove();
    return;
  }

  screen.screenborders.remove(b);

  const del = [] as [ScreenBorder, ScreenHalfEdge][];

  for (const he of b.halfedges) {
    if (he.border === b) continue;

    for (const he2 of he.border.halfedges) {
      if (he2.border === b) {
        del.push([he.border, he2]);
      }
    }
  }

  for (const d of del) {
    d[0].halfedges.remove(d[1]);
  }

  delete screen._edgemap[ScreenBorder.hash(b.v1, b.v2)];
  delete screen._idmap[b._id];

  b.v1.borders.remove(b);
  b.v2.borders.remove(b);

  if (b.v1.borders.length === 0) {
    screen.killScreenVertex(b.v1);
  }
  if (b.v2.borders.length === 0) {
    screen.killScreenVertex(b.v2);
  }

  b.remove();

  return screen;
}

/** Whether a border is on the edge of the layout, or of the screen for a floating tile. */
export function isBorderOuter(screen: AnyScreen, border: ScreenBorder) {
  let sides = 0;

  for (const he of border.halfedges) {
    sides |= 1 << he.side;
  }

  let bits = 0;
  for (let i = 0; i < 4; i++) {
    bits += sides & (1 << i) ? 1 : 0;
  }

  let ret = bits < 2;
  let floating = false;

  for (const sarea of border.sareas) {
    floating = floating || Boolean(sarea.floating);
  }

  if (floating) {
    //check if border is on screen limits
    const axis = border.horiz ? 1 : 0;

    ret = Math.abs(border.v1[axis] - screen.pos[axis]) < 4;
    ret = ret || Math.abs(border.v1[axis] - screen.pos[axis] - screen.size[axis]) < 4;
  }

  border.outer = ret;
  return ret;
}

export function isBorderMovable(screen: AnyScreen, b: ScreenBorder) {
  if (screen.fixedLayout) return false;
  if (screen.allBordersMovable) return true;

  for (const he of b.halfedges) {
    if (he.sarea.borderLock & (1 << he.side)) {
      return false;
    }
  }

  let ok = !screen.isBorderOuter(b);

  for (const sarea of b.sareas) {
    if (sarea.floating) {
      ok = true;
      break;
    }
  }

  return ok;
}

/** The borders in line with `b` that connect to it, in order along the line. */
export function walkBorderLine(b: ScreenBorder) {
  const visit = new util.set();
  let ret = [b];
  visit.add(b);

  const rec = (b: ScreenBorder, v: ScreenVert | undefined) => {
    if (!v) return;
    for (const b2 of v.borders) {
      if (b2 === b) {
        continue;
      }

      if (b2.horiz === b.horiz && !visit.has(b2)) {
        visit.add(b2);
        ret.push(b2);
        rec(b2, b2.otherVertex(v));
      }
    }
  };

  rec(b, b.v1);
  const ret2 = ret;
  ret = [];

  rec(b, b.v2);
  ret2.reverse();

  return ret2.concat(ret);
}

/** Moves the whole line `b` is part of. If `strict`, refuses when the line is longer than `b`. */
export function moveBorder(screen: AnyScreen, b: ScreenBorder, df: number, strict: boolean) {
  const axis = (b.horiz as unknown as number) & 1;
  const axis2 = axis ^ 1;

  const min = Math.min(b.v1![axis2 as Number2] as number, b.v2![axis2 as Number2] as number);
  const max = Math.max(b.v1![axis2 as Number2] as number, b.v2![axis2 as Number2] as number);

  const test = (v: ScreenVert) => {
    return v[axis2 as Number2] >= min && v[axis2 as Number2] <= max;
  };

  const vs = new Set<ScreenVert>();

  for (const b2 of screen.walkBorderLine(b)) {
    if (strict && !test(b2.v1) && !test(b2.v2)) {
      return false;
    }

    vs.add(b2.v1);
    vs.add(b2.v2);
  }

  for (const v of vs) {
    v[axis as Number2] += df;
  }

  for (const v of vs) {
    for (const b of v.borders) {
      for (const sarea of b.sareas) {
        sarea.loadFromVerts();
      }
    }
  }
  return true;
}

/** Removes the borders with no half-edges. */
export function cleanupBorders(screen: AnyScreen) {
  const del = new Set<ScreenBorder>();

  for (const b of screen.screenborders) {
    if (b.halfedges.length === 0) {
      del.add(b);
    }
  }

  for (const b of del) {
    delete screen._edgemap[b._hash!];
    HTMLElement.prototype.remove.call(b);
  }
}
