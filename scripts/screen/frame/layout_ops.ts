import { UIBase } from "../../core/ui_base";
import { reportRefusal } from "../../path-controller/toolsys/refusal";
import { ToolRefusedError } from "../../path-controller/toolsys/toolop";
import { haveModal } from "../../path-controller/util/simple_events";
import { Vector2, type Number2 } from "../../path-controller/util/vectormath";
import type { IAreaConstructor } from "../area_base";
import { refuseLayoutChange } from "../fixed_layout";
import type { Screen } from "../FrameManager";
import type { ScreenBorder } from "../FrameManager_mesh";
import { Area, AreaFlags, type AreaAny, type ScreenArea, type ScreenAreaAny } from "../ScreenArea";
import { commitLayout } from "./commit";

type AnyScreen = Screen<any, any>;

/** Verts are snapped to whole pixels, so edges that meet can be this far apart. */
const EDGE_SLOP = 2;

/** The side of a neighbour that meets `side`, both numbered as in `BorderSides`. */
const oppositeSide = (side: number) => side ^ 2;

/** The docked tiles that touch `side` of `sarea` and cover it exactly, or none. */
function tilesCovering(sareas: ScreenAreaAny[], sarea: ScreenAreaAny, side: number) {
  const out: ScreenAreaAny[] = [];
  if (sarea.floating) {
    return out;
  }
  const axis = (side & 1) as Number2;
  const along = (axis ^ 1) as Number2;
  // the left and top sides are at the tile's position, the others at its far edge
  const atPos = side === 0 || side === 3;
  const edge = sarea.pos[axis] + (atPos ? 0 : sarea.size[axis]);
  const start = sarea.pos[along];
  const end = start + sarea.size[along];

  let covered = 0;
  for (const other of sareas) {
    if (other === sarea || other.floating || other.hidden) continue;
    if (Math.abs(other.pos[axis] + (atPos ? other.size[axis] : 0) - edge) > EDGE_SLOP) continue;

    const a = other.pos[along];
    const b = a + other.size[along];
    if (b <= start + EDGE_SLOP || a >= end - EDGE_SLOP) continue;
    if (a < start - EDGE_SLOP || b > end + EDGE_SLOP) return [];

    covered += b - a;
    out.push(other);
  }
  return Math.abs(covered - (end - start)) <= EDGE_SLOP * out.length ? out : [];
}

/** Whether a lock keeps `sarea` from merging over `side` into `others`. */
function sideLocked(sarea: ScreenAreaAny, side: number, others: ScreenAreaAny[]) {
  const holds = (tile: ScreenAreaAny, at: number) =>
    Boolean(tile.borderLock & (1 << at)) || Boolean(tile.flag & AreaFlags.NO_COLLAPSE);
  return holds(sarea, side) || others.some((other) => holds(other, oppositeSide(side)));
}

/** Whether `sarea` is as wide or as high as the screen, so that taking it out leaves no hole. */
export function spansScreen(screen: AnyScreen, sarea: ScreenAreaAny) {
  return ([0, 1] as const).some((axis) => sarea.size[axis] >= screen.size[axis] - EDGE_SLOP);
}

/** Grows `other` over the space of `sarea`, which it touches on `side` of `sarea`. */
function growOver(other: ScreenAreaAny, sarea: ScreenAreaAny, side: number) {
  const axis = (side & 1) as Number2;
  const start = Math.min(other.pos[axis], sarea.pos[axis]);
  const end = Math.max(other.pos[axis] + other.size[axis], sarea.pos[axis] + sarea.size[axis]);
  other.pos[axis] = start;
  other.size[axis] = end - start;
}

export function collapseArea<S extends AnyScreen>(
  screen: S,
  sarea: ScreenAreaAny,
  border?: ScreenBorder
): S | undefined {
  if (refuseLayoutChange(screen) || !screen.sareas.includes(sarea)) {
    return;
  }

  const sides = [0, 1, 2, 3].map((side) => {
    const tiles = tilesCovering(screen.sareas, sarea, side);
    return { side, tiles, locked: sideLocked(sarea, side, tiles) };
  });
  const given = border ? sides[sarea._borders.indexOf(border)] : undefined;
  const open = sides.filter(({ tiles, locked }) => tiles.length > 0 && !locked);
  const into =
    open.find((side) => side === given) ?? open.find(({ tiles }) => tiles.length === 1) ?? open[0];

  const spans = spansScreen(screen, sarea);
  const held =
    Boolean(sarea.flag & AreaFlags.NO_COLLAPSE) ||
    sides.some(({ tiles, locked }) => tiles.length > 0 && locked);
  const lockedGiven = given?.locked && given.tiles.length > 0;
  if (lockedGiven || (!into && !sarea.floating && (held || !spans))) {
    const reason = "This area is locked in place, or has no neighbor to give its space to.";
    reportRefusal(new ToolRefusedError(reason), screen.ctx);
    return;
  }

  for (const tile of into?.tiles ?? []) {
    growOver(tile, sarea, into!.side);
  }

  screen.sareas.remove(sarea);
  sarea.remove();

  if (screen.sareas.active === sarea) {
    screen.setActiveArea(into?.tiles[0]);
  }

  commitLayout(screen, true);

  return screen;
}

export function splitArea(
  screen: AnyScreen,
  sarea: ScreenAreaAny,
  t: number,
  horiz: boolean,
  activate: boolean
) {
  const w = sarea.size[0];
  const h = sarea.size[1];
  let s1;
  let s2;

  if (!horiz) {
    s1 = sarea;
    if (s1.ctx === undefined) {
      s1.ctx = screen.ctx;
    }
    s2 = s1.copy(screen);

    s1.size[0] *= t;
    s2.size[0] *= 1.0 - t;

    s2.pos[0] += w * t;
  } else {
    s1 = sarea;
    if (s1.ctx === undefined) {
      s1.ctx = screen.ctx;
    }
    s2 = s1.copy(screen);

    s1.size[1] *= t;
    s2.size[1] *= 1.0 - t;

    s2.pos[1] += h * t;
  }

  if (s2.ctx === undefined) {
    s2.ctx = screen.ctx;
  }
  screen.appendChild(s2);

  s1.on_resize(s1.size);
  s2.on_resize(s2.size);

  screen.regenBorders();
  screen.solveAreaConstraints();

  s1.setCSS();
  s2.setCSS();

  screen.setCSS();

  //XXX not sure if this is right place to do this or really necassary
  if (s2.area !== undefined) s2.area.onadd();

  if (activate) {
    screen.setActiveArea(s2);
  }

  return s2;
}

export function replaceArea(screen: AnyScreen, dst: ScreenAreaAny, src: ScreenAreaAny) {
  if (dst === src) return;

  src.pos[0] = dst.pos[0];
  src.pos[1] = dst.pos[1];
  src.size[0] = dst.size[0];
  src.size[1] = dst.size[1];

  src.floating = dst.floating;
  src._borders = dst._borders;
  src._verts = dst._verts;

  if (!screen.sareas.includes(src)) {
    screen.sareas.push(src);
    screen.shadow.appendChild(src);
  }

  screen.sareas.remove(dst);
  dst.remove();

  if (screen.sareas.active === dst) {
    screen.setActiveArea(src);
  }

  commitLayout(screen, false);
}

export function removeArea(screen: AnyScreen, sarea: ScreenAreaAny, destroy: boolean) {
  if (!screen.sareas.includes(sarea)) {
    console.warn(sarea, "<- Warning: tried to remove unknown area");
    return;
  }

  screen.sareas.remove(sarea);
  sarea.remove(destroy);

  if (screen.sareas.active === sarea) {
    screen.setActiveArea(undefined);
  }

  commitLayout(screen, false);
  screen.drawUpdate();
}

/** Collapses each tile with no editor into the neighbour it shares a whole border with. */
export function mergeBlankAreas(screen: AnyScreen) {
  for (const b of screen.screenborders) {
    if (b.locked) {
      continue;
    }

    let blank: ScreenArea | undefined;
    let sarea: ScreenArea | undefined;

    for (const he of b.halfedges) {
      if (!he.sarea.area) {
        blank = he.sarea;
        sarea = b.getOtherSarea(blank);

        const axis = b.horiz ? 1 : 0;

        if (blank && sarea && blank.size[axis] !== sarea.size[axis]) {
          blank = sarea = undefined;
        }

        if (blank && sarea) {
          break;
        } else {
          blank = undefined;
          sarea = undefined;
        }
      }
    }

    if (blank && sarea && blank !== sarea) {
      screen.collapseArea(blank, b);
    }
  }

  screen.cleanupBorders();
}

/** Moves `area` out of its tile into a new floating one, which it returns. */
export function floatArea(screen: AnyScreen, area: AreaAny) {
  const sarea = area.parentWidget as ScreenArea;

  /* already floating? */
  if (sarea.floating || refuseLayoutChange(screen)) {
    return sarea;
  }

  sarea.editors.remove(area);
  delete sarea.editormap[(area.constructor as unknown as IAreaConstructor).define().areaname!];
  sarea.area = undefined;

  HTMLElement.prototype.remove.call(area);

  const sarea2 = UIBase.createElement("screenarea-x", true) as ScreenArea;
  sarea2.floating = true;

  sarea2.pos = new Vector2(sarea.pos);
  sarea2.pos.addScalar(5);

  sarea2.size = new Vector2(sarea.size);

  sarea2.editors.push(area);
  sarea2.editormap[Area.getAreaName(area)] = area;

  sarea2.shadow.appendChild(area);
  sarea2.area = area;

  area.push_ctx_active();
  area.pop_ctx_active();

  sarea2._syncAreaBox();
  area.parentWidget = sarea2;
  area.owning_sarea = sarea2;

  sarea.flushSetCSS();
  sarea.flushUpdate();

  sarea2.flushSetCSS();
  sarea2.flushUpdate();

  screen.appendChild(sarea2);

  if (sarea.editors.length > 0) {
    const area2 = sarea.editors[0];
    sarea.switch_editor(area2.constructor);

    sarea.flushSetCSS();
    sarea.flushUpdate();
  }

  sarea2.loadFromPosSize();
  sarea2.bringToFront();
  screen.setActiveArea(sarea2);

  screen.mergeBlankAreas();
  screen.cleanupBorders();

  return sarea2;
}

/** Makes `child`, about to go into the screen's shadow root, one of its tiles. */
export function adoptTile(screen: AnyScreen, child: ScreenArea) {
  child.screen = screen;
  if (child.ctx === undefined) {
    child.ctx = screen.ctx;
  }
  child.parentWidget = screen;

  screen.sareas.push(child);

  if (child.size.dot(child.size) === 0) {
    child.size[0] = screen.size[0];
    child.size[1] = screen.size[1];
  }

  if (!(child as any)._has_evts) {
    (child as any)._has_evts = true;

    const onfocus = () => {
      if (!haveModal()) {
        screen.setActiveArea(child);
      }
    };

    const onblur = () => {
      //XXX this is causing bugs
      //if (screen.sareas.active === child) {
      //  screen.sareas.active = undefined;
      //}
    };

    child.addEventListener("focus", onfocus);
    child.addEventListener("mouseenter", onfocus);
    child.addEventListener("blur", onblur);
    child.addEventListener("mouseleave", onblur);
  }

  screen.regenBorders();
  child.setCSS();
  screen.drawUpdate();
  child.checkInit();
}
