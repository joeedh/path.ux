"use strict";

import cconst, { isMobileUI } from "../config/const";

import { Vector2 } from "../path-controller/util/vectormath";
import * as ui_base from "../core/ui_base";
import { ToolHandler, type GestureStart } from "../path-controller/toolsys/toolhandler";
import type { Screen } from "./FrameManager";
import type { Overdraw } from "../util/ScreenOverdraw";
import type { SVGRectWithColor } from "../util/ScreenOverdraw";
import type { ScreenBorder, ScreenBorderAny, ScreenVert } from "./FrameManager_mesh";
import { ToolStack } from "../path-controller/toolsys/toolstack";

// TODO: these tools do not need a toolstack; drop the getter and run them directly.

// eslint-disable-next-line @typescript-eslint/no-unused-vars
let toolstack_getter = function (): ToolStack {
  throw new Error("must pass a toolstack getter to registerToolStackGetter");
};

export function registerToolStackGetter(func: () => ToolStack) {
  toolstack_getter = func;
}

import { IContextBase } from "../core/context_base";
import { ScreenArea, ScreenAreaAny } from "./ScreenArea";
import { IAreaConstructor } from "./area_base";
import { refuseLayoutChange } from "./fixed_layout";

/**
 * The base of the screen's tools. They run no op and never reach the toolstack; `start(ctx, how)`
 * begins one, and the pointer's release ends it.
 */
export class ScreenTool<CTX extends IContextBase = IContextBase> extends ToolHandler<
  undefined,
  CTX
> {
  screen: Screen<CTX>;
  overdraw?: Overdraw<CTX>;
  /** Whether the tool changes the layout, so that a fixed layout refuses it. */
  changesLayout = true;

  constructor(screen: Screen<CTX>) {
    super();
    this.screen = screen;
  }

  override start(ctx: CTX, how: GestureStart = {}) {
    if (this.running || this.ended) {
      return;
    }
    if (this.changesLayout && refuseLayoutChange(this.screen)) {
      this.end(true);
      return;
    }

    this.overdraw = ui_base.UIBase.createElement("overdraw-x") as Overdraw<CTX>;
    this.overdraw.start(this.screen);
    super.start(ctx, { ...how, elem: how.elem ?? this.screen });
  }

  override end(cancelled = false) {
    const { running } = this;
    if (running && cancelled) {
      this.restore();
    }
    this.overdraw?.end();
    super.end(cancelled);
    if (running) {
      this.finish(cancelled);
    }
  }

  /** Puts back what the tool changed. A cancel calls it before the input is given back. */
  protected restore() {}

  /** Called once the input is given back, however the tool ended. */
  protected finish(_cancelled: boolean) {}

  on_pointerup(_e: PointerEvent) {
    this.end();
  }
}

interface BorderWithOld<CTX extends IContextBase = any> extends ScreenBorder<CTX> {
  oldv1: Vector2;
  oldv2: Vector2;
}

export class AreaResizeTool<CTX extends IContextBase = any> extends ScreenTool<CTX> {
  sarea: ScreenAreaAny;
  start_mpos: Vector2;
  side: number;
  /** The layout the drag found, which Escape and a cancelled pointer put back. */
  startVerts: [ScreenVert<CTX>, number, number][];
  startSize: Vector2;
  startPos: Vector2;
  /** The same layout as boxes, for when the mesh was rebuilt and `startVerts` are gone. */
  startBoxes: [ScreenAreaAny, Vector2, Vector2][];

  constructor(screen: Screen<CTX>, border: ScreenBorderAny, mpos: Vector2 | number[]) {
    super(screen);

    this.start_mpos = new Vector2(mpos);

    this.sarea = border.sareas[0];
    if (!this.sarea || border.dead) {
      console.log(border.dead, border);
      throw new Error("border corruption");
    }

    this.screen = screen;
    this.side = this.sarea._side(border);

    this.startVerts = screen.screenverts.map((v) => [v, v[0], v[1]]);
    this.startSize = new Vector2(screen.size);
    this.startPos = new Vector2(screen.pos);
    this.startBoxes = screen.sareas.map((s) => [s, new Vector2(s.pos), new Vector2(s.size)]);
  }

  /** Puts the borders back where the drag found them. */
  protected override restore() {
    const { screen } = this;
    screen.size.load(this.startSize);
    screen.pos.load(this.startPos);

    const verts = new Set(screen.screenverts);
    if (this.startVerts.every(([v]) => verts.has(v))) {
      for (const [v, x, y] of this.startVerts) {
        v[0] = x;
        v[1] = y;
      }
      return;
    }

    for (const [sarea, pos, size] of this.startBoxes) {
      if (screen.sareas.includes(sarea)) {
        sarea.pos.load(pos);
        sarea.size.load(size);
      }
    }
    screen.regenBorders();
  }

  get border() {
    return this.sarea._borders[this.side];
  }

  getBorders() {
    const horiz = this.border.horiz;

    const ret: ScreenBorder<CTX>[] = [];
    const visit = new Set<number>();

    const rec = (v: ScreenVert<CTX>) => {
      if (visit.has(v._id)) {
        return;
      }

      visit.add(v._id);

      for (const border of v.borders) {
        if (border.horiz == horiz && !visit.has(border._id)) {
          visit.add(border._id);
          ret.push(border);

          rec(border.otherVertex(v));
        }
      }
    };

    rec(this.border.v1);
    rec(this.border.v2);

    return ret;
  }

  protected override finish() {
    this.screen.snapScreenVerts();
    this.screen.regenBorders();
    this.screen.snapScreenVerts();
    this.screen.loadFromVerts();
  }

  on_pointermove(e: PointerEvent) {
    const mpos = new Vector2([e.x, e.y]);

    mpos.sub(this.start_mpos);

    const axis = this.border.horiz ? 1 : 0;

    this.overdraw!.clear();

    const borders = this.getBorders() as BorderWithOld[];

    const color = cconst.DEBUG.screenborders
      ? "rgba(1.0, 0.5, 0.0, 0.1)"
      : "rgba(1.0, 0.5, 0.0, 1.0)";

    let bad = false;

    for (const border of borders) {
      bad = bad || !this.screen.isBorderMovable(border);

      border.oldv1 = new Vector2(border.v1);
      border.oldv2 = new Vector2(border.v2);
    }

    if (bad) {
      console.log("border is not movable");
      return;
    }

    const check = () => {
      let count = 0;

      for (const sarea of this.screen.sareas) {
        if (sarea.size[0] < 15 || sarea.size[1] < 15) {
          count++;
        }
      }

      return count;
    };

    const badcount = check();

    let fitToSize = true;

    const df = mpos[axis] as number;
    const border = this.border;

    this.screen.moveBorder(border, df, false);

    for (const border of borders) {
      // do not fit to size if border is on an outer edge
      if (border.outer) {
        fitToSize = false;
      }

      this.overdraw!.line(
        border.v1 as unknown as number[],
        border.v2 as unknown as number[],
        color
      );
    }

    this.start_mpos[0] = e.x;
    this.start_mpos[1] = e.y;
    this.screen.loadFromVerts();
    this.screen.setCSS();

    if (check() != badcount) {
      console.log("bad");

      for (const border of borders) {
        border.v1.load(border.oldv1);
        border.v2.load(border.oldv2);
      }
    }

    this.screen.snapScreenVerts(fitToSize);
    this.screen.loadFromVerts();
    this.screen.solveAreaConstraints(fitToSize);
    this.screen.setCSS();
    this.screen.updateDebugBoxes();
    this.screen._fireResizeCB();
  }
}

export class SplitTool<CTX extends IContextBase = IContextBase> extends ScreenTool<CTX> {
  sarea: ScreenArea<CTX> | undefined;
  t: number | undefined;
  horiz: boolean | undefined;

  constructor(screen: Screen<CTX>) {
    super(screen);

    this.sarea = undefined;
    this.t = undefined;
  }

  protected override finish(cancelled: boolean) {
    const { sarea, screen } = this;
    if (cancelled || !sarea) {
      return;
    }

    screen.splitArea(sarea, this.t, this.horiz, true);
    screen._internalRegenAll();
  }

  on_pointermove(e: PointerEvent) {
    let x = e.x;
    let y = e.y;

    const screen = this.screen;

    const sarea = screen.findScreenArea(x, y);

    this.overdraw!.clear();

    if (sarea !== undefined) {
      x = (x - sarea.pos[0]) / sarea.size[0];
      y = (y - sarea.pos[1]) / sarea.size[1];

      const dx = 1.0 - Math.abs(x - 0.5);
      const dy = 1.0 - Math.abs(y - 0.5);

      this.sarea = sarea;
      const horiz = (this.horiz = dx < dy);

      if (horiz) {
        this.t = y;
        this.overdraw!.line([sarea.pos[0], e.y], [sarea.pos[0] + sarea.size[0], e.y]);
      } else {
        this.t = x;
        this.overdraw!.line([e.x, sarea.pos[1]], [e.x, sarea.pos[1] + sarea.size[1]]);
      }
    }
  }

  on_pointerdown(e: PointerEvent) {
    this.end();

    if (e.button) {
      e.stopPropagation();
      e.preventDefault();
    }
  }
}

export class RemoveAreaTool<CTX extends IContextBase = IContextBase> extends ScreenTool<CTX> {
  _border: ScreenBorderAny | undefined;
  sarea: ScreenArea<CTX> | undefined;

  constructor(screen: Screen<CTX>, border?: ScreenBorder<CTX>) {
    super(screen);

    this._border = border;

    this.sarea = undefined;
  }

  protected override finish(cancelled: boolean) {
    const { sarea, screen } = this;
    if (cancelled || !sarea) {
      return;
    }

    screen.collapseArea(sarea, this._border);
    screen._internalRegenAll();
  }

  on_pointermove(e: PointerEvent) {
    const x = e.x;
    const y = e.y;

    const screen = this.screen;

    const sarea = screen.findScreenArea(x, y);

    this.overdraw!.clear();

    if (sarea !== undefined) {
      this.sarea = sarea;
      this.overdraw!.rect(
        sarea.pos as unknown as number[],
        sarea.size as unknown as number[],
        "rgba(0,0,0,0.1)"
      );
    }
  }

  on_pointerdown(e: PointerEvent) {
    this.end();

    if (e.button) {
      e.stopPropagation();
      e.preventDefault();
    }
  }
}

interface DragBoxRect<CTX extends IContextBase = IContextBase> extends SVGRectWithColor {
  sarea: ScreenArea<CTX>;
  horiz: boolean | number;
  t: number;
  side: string | number;
  rect: SVGRectWithColor | undefined;
  onclick: (e: PointerEvent | MouseEvent) => void;
}

interface DragBox<CTX extends IContextBase = IContextBase> {
  sarea: ScreenArea<CTX>;
  horiz: boolean | number;
  t: number;
  side: string | number;
}

export class AreaDragTool<CTX extends IContextBase = IContextBase> extends ScreenTool<CTX> {
  dropArea: boolean;
  excludeAreas: Set<ScreenArea<CTX>>;
  cursorbox: SVGRectWithColor | undefined;
  boxes: DragBoxRect<CTX>[] & { active?: DragBoxRect<CTX> };
  sarea: ScreenArea<CTX> | undefined;
  start_mpos: Vector2;
  color: string;
  hcolor: string;
  curbox: DragBoxRect<CTX> | undefined;

  constructor(screen: Screen<CTX>, sarea: ScreenArea<CTX> | undefined, mpos: Vector2 | number[]) {
    super(screen);

    this.dropArea = false;
    this.excludeAreas = new Set();
    this.cursorbox = undefined;
    this.boxes = [];
    this.boxes.active = undefined;
    this.color = "";
    this.hcolor = "";

    this.sarea = sarea;
    this.start_mpos = new Vector2(mpos);
    this.screen = screen;
  }

  /** Brings the borders and the bounds up to date with the areas. */
  protected override finish() {
    this.screen.regenBorders();
    this.screen.solveAreaConstraints();
    this.screen.snapScreenVerts();
    this.screen._recalcAABB();
  }

  getBoxRect(b: DragBox<CTX>) {
    const sa = b.sarea;
    let pos: number[];
    let size: number[];

    // A horiz of -1 is replacement rather than a split, so the box covers the whole area.
    if (b.horiz == -1) {
      pos = sa.pos as unknown as number[];
      size = sa.size as unknown as number[];
    } else if (b.horiz) {
      if (b.side == "b") {
        pos = [sa.pos[0], sa.pos[1] + sa.size[1] * b.t];
        size = [sa.size[0], sa.size[1] * (1.0 - b.t)];
      } else {
        pos = [sa.pos[0], sa.pos[1]];
        size = [sa.size[0], sa.size[1] * b.t];
      }
    } else {
      if (b.side == "r") {
        pos = [sa.pos[0] + sa.size[0] * b.t, sa.pos[1]];
        size = [sa.size[0] * (1.0 - b.t), sa.size[1]];
      } else {
        pos = [sa.pos[0], sa.pos[1]];
        size = [sa.size[0] * b.t, sa.size[1]];
      }
    }

    const color = "rgba(100, 100, 100, 0.2)";

    const ret = this.overdraw!.rect(pos!, size!, color);
    ret.style.pointerEvents = "none";

    return ret;
  }

  doSplit(b: DragBox<CTX>) {
    if (this.sarea) {
      return this.doSplitDrop(b);
    }

    const dst = b.sarea;
    const screen = this.screen;

    const t = b.t;

    screen.splitArea(dst, t, b.horiz as boolean, true);

    screen._internalRegenAll();
  }

  doSplitDrop(b: DragBox<CTX>) {
    // Replacing an area with itself changes nothing.
    if (b.horiz === -1 && b.sarea === this.sarea) {
      return;
    }

    let can_rip: boolean;
    const sa = this.sarea!;
    const screen = this.screen;

    // An area can be ripped out only if removing it leaves the rest rectangular: it spans the
    // full screen in one axis, or it floats. Dropping onto itself (or onto a neighbor it would
    // split against) is not a rip
    can_rip = sa.size[0] === screen.size[0] || sa.size[1] === screen.size[1];
    can_rip = can_rip || sa.floating;
    can_rip = can_rip && b.sarea !== sa;
    can_rip = can_rip && (b.horiz === -1 || !screen.areasBorder(sa, b.sarea));

    const expand = b.horiz === -1 && b.sarea !== sa && screen.areasBorder(b.sarea, sa);

    can_rip = can_rip || expand;

    if (can_rip) {
      // the tile is put back below, so its background tabs have to live
      screen.removeArea(sa, false);
      screen.snapScreenVerts();
    }

    if (b.horiz === -1) {
      const src = this.sarea!;
      const dst = b.sarea as ScreenArea<CTX>;

      if (can_rip && src !== dst) {
        let mm: ReturnType<Screen<CTX>["minmaxArea"]> | undefined;

        // An expanding drop takes over the consumed area's extent as well as its slot.
        if (expand) {
          mm = screen.minmaxArea(src);
          screen.minmaxArea(dst, mm);
        }

        if (src.floating) {
          const old = dst.editors;

          dst.editors = [];
          dst.editormap = {};

          if (
            dst.area &&
            !(
              (dst.area.constructor as unknown as IAreaConstructor).define().areaname! in
              src.editormap
            )
          ) {
            dst.area.push_ctx_active();
            dst.area.on_area_inactive();
            dst.area.remove();
            dst.area.pop_ctx_active();
          }

          for (const editor of old) {
            const def = (editor.constructor as unknown as IAreaConstructor).define();

            let bad = false;

            for (const editor2 of src.editors) {
              if (editor.constructor === editor2.constructor) {
                bad = true;
                break;
              }
            }

            if (!bad) {
              dst.editors.push(editor);
              dst.editormap[def.areaname!] = editor;
            }
          }

          for (const editor of src.editors) {
            const def = (editor.constructor as unknown as IAreaConstructor).define();

            dst.editormap[def.areaname!] = editor;
            dst.editors.push(editor);

            if (editor.owning_sarea) {
              editor.owning_sarea = dst;
            }

            if (editor.parentWidget) {
              editor.parentWidget = dst;
            }
          }

          dst.switcher?.flagUpdate();

          dst.area = src.area;
          dst.shadow.appendChild(src.area!);

          src.area = undefined;
          src.editors = [];
          src.editormap = {};

          dst.on_resize(dst.size);

          dst.flushSetCSS();
          dst.flushUpdate();

          // off the screen already; its editors moved to dst, so only the empty tile is destroyed
          src.remove();
          screen.snapScreenVerts();
          screen.setActiveArea(dst);

          return;
        } else {
          screen.replaceArea(dst, src);
          screen.setActiveArea(src);
        }

        if (expand) {
          src.pos[0] = mm!.min[0];
          src.pos[1] = mm!.min[1];

          src.size[0] = mm!.max[0] - mm!.min[0];
          src.size[1] = mm!.max[1] - mm!.min[1];

          src.loadFromPosSize();

          screen._internalRegenAll();
        }
      } else {
        const landed = src.copy(screen);
        screen.replaceArea(dst as ScreenArea<CTX>, landed);
        screen.setActiveArea(landed);
        screen._internalRegenAll();
      }
    } else {
      const src = this.sarea!;
      const dst = b.sarea as ScreenArea<CTX>;

      const t = b.t;

      let nsa = screen.splitArea(dst, t, b.horiz as boolean);

      if (b.side === "l" || b.side === "t") {
        nsa = dst;
      }

      const landed = can_rip ? src : src.copy(screen);
      screen.replaceArea(nsa, landed);
      screen.setActiveArea(landed);

      screen._internalRegenAll();
    }
  }

  makeBoxes(sa: ScreenArea<CTX>) {
    const sz = isMobileUI() ? 100 : 40;
    const cx = sa.pos[0] + sa.size[0] * 0.5;
    const cy = sa.pos[1] + sa.size[1] * 0.5;

    const color = (this.color = "rgba(200, 200, 200, 0.55)");
    const hcolor = (this.hcolor = "rgba(230, 230, 230, 0.75)");
    let idgen = 0;
    const boxes = this.boxes;

    const box = (
      x: number,
      y: number,
      sz: number[],
      horiz: boolean | number,
      t: number,
      side: string | number
    ) => {
      const b = this.overdraw!.rect(
        [x - sz[0] * 0.5, y - sz[1] * 0.5],
        sz,
        color
      ) as DragBoxRect<CTX>;
      b.style.borderRadius = "14px";

      boxes.push(b);

      b.sarea = sa;

      const style = document.createElement("style");
      const cls = `mybox_${idgen++}`;

      b.horiz = horiz;
      b.t = t;
      b.side = side;
      b.setAttribute("class", cls);
      b.setAttribute("is_box", "true");

      b.addEventListener("pointermove", this.on_pointermove.bind(this));

      const onclick = (b.onclick = (e: PointerEvent | MouseEvent) => {
        if ((e.type === "pointerdown" || e.type === "pointerup") && e.button !== 0) {
          return; // a non-left button is handled by the cancel path instead
        }

        console.log("split click");

        if (this.running) {
          this.end();
          this.doSplit(b);

          e.preventDefault();
          e.stopPropagation();
        }
      });

      b.addEventListener("click", onclick);
      b.addEventListener("pointerdown", onclick);
      b.addEventListener("pointerup", onclick);

      b.addEventListener("pointerenter", (e: Event) => {
        if (this.curbox !== undefined) {
          if (this.curbox.rect) {
            this.curbox.rect.remove();
            this.curbox.rect = undefined;
          }
        }

        if (b.rect !== undefined) {
          b.rect.remove();
          b.rect = undefined;
        }

        b.rect = this.getBoxRect(b) as SVGRectWithColor;
        this.curbox = b;

        b.setColor(hcolor);
      });

      b.addEventListener("pointerleave", (e: Event) => {
        if (b.rect) {
          b.rect.remove();
          b.rect = undefined;
        }

        if (this.curbox === b) {
          this.curbox = undefined;
        }

        b.setColor(color);
      });

      style.textContent = `
        .${cls}:hover {
          background-color : orange;
          fill:orange;stroke-width:2
        }
      `;
      b.appendChild(style);
      b.setAttribute("class", cls);

      return b;
    };

    const pad = 5;

    if (this.sarea) {
      box(cx, cy, [sz, sz], -1, -1, -1);
    }

    box(cx - sz * 0.75 - pad, cy, [sz * 0.5, sz], false, 0.5, "l");
    box(cx - sz * 1.2 - pad, cy, [sz * 0.25, sz], false, 0.3, "l");

    box(cx + sz * 0.75 + pad, cy, [sz * 0.5, sz], false, 0.5, "r");
    box(cx + sz * 1.2 + pad, cy, [sz * 0.25, sz], false, 0.7, "r");

    box(cx, cy - sz * 0.75 - pad, [sz, sz * 0.5], true, 0.5, "t");
    box(cx, cy - sz * 1.2 - pad, [sz, sz * 0.25], true, 0.3, "t");

    box(cx, cy + sz * 0.75 + pad, [sz, sz * 0.5], true, 0.5, "b");
    box(cx, cy + sz * 1.2 + pad, [sz, sz * 0.25], true, 0.7, "b");
  }

  getActiveBox(x: number, y: number) {
    for (const n of this.boxes) {
      if (n.hasAttribute?.("is_box")) {
        const rect = n.getClientRects()[0];

        if (x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height) {
          return n;
        }
      }
    }
  }

  on_drag(e: PointerEvent) {
    this.on_pointermove(e);
  }

  on_dragend(e: PointerEvent) {
    this.on_pointerup(e);
  }

  on_pointermove(e: PointerEvent) {
    let wid = 55;
    const color = "rgb(200, 200, 200, 0.7)";

    // Boxes are fed events by hand so touch works: pushModalLight routes touch to
    // pointer events only when no touch handlers are present.
    const n = this.getActiveBox(e.x, e.y);

    if (n !== undefined) {
      n.setColor(this.hcolor);
    }

    if (this.boxes.active !== undefined && this.boxes.active !== n) {
      this.boxes.active.setColor(this.color);
      this.boxes.active.dispatchEvent(new PointerEvent("pointerleave", e));
    }

    if (n !== undefined) {
      n.dispatchEvent(new PointerEvent("pointerenter", e));
    }

    this.boxes.active = n;
    if (this.sarea === undefined) {
      return;
    }

    if (this.cursorbox === undefined) {
      wid = 25;
      this.cursorbox = this.overdraw!.rect([e.x - wid * 0.5, e.y - wid * 0.5], [wid, wid], color);
      this.cursorbox.style.pointerEvents = "none";
    } else {
      this.cursorbox.setAttribute("x", "" + (e.x - wid * 0.5));
      this.cursorbox.setAttribute("y", "" + (e.y - wid * 0.5));
    }
  }

  override on_pointerup(e: PointerEvent) {
    console.log("e.button", e.button, e, e.x, e.y, this.getActiveBox(e.x, e.y));

    if (e.button) {
      e.stopPropagation();
      e.preventDefault();
    } else {
      const box = this.getActiveBox(e.x, e.y);

      if (box !== undefined) {
        box.onclick(e);
      }
    }

    if (this.running) {
      this.end();
    } else {
      // the drop ended the tool and then changed the areas
      this.finish();
    }
  }

  override start(ctx: CTX, how?: GestureStart) {
    super.start(ctx, how);
    if (!this.running) {
      return;
    }

    const screen = this.screen;

    this.overdraw!.clear();

    if (this.sarea && !this.excludeAreas.has(this.sarea)) {
      const sa = this.sarea;
      const box = this.overdraw!.rect(
        sa.pos as unknown as number[],
        sa.size as unknown as number[],
        "rgba(100, 100, 100, 0.5)"
      );

      box.style.pointerEvents = "none";
    }

    for (const sa of screen.sareas) {
      if (this.excludeAreas.has(sa)) {
        continue;
      }

      this.makeBoxes(sa);
    }
  }
}

export class AreaMoveAttachTool<CTX extends IContextBase = IContextBase> extends AreaDragTool<CTX> {
  first: boolean;
  mpos: Vector2;
  start_mpos2: Vector2;
  start_pos: Vector2;

  constructor(screen: Screen<CTX>, sarea: ScreenArea<CTX>, mpos: Vector2 | number[]) {
    super(screen, sarea, mpos);

    this.excludeAreas = new Set([sarea]);

    this.dropArea = true;
    this.first = true;
    this.sarea = sarea;
    this.mpos = new Vector2(mpos);
    this.start_mpos2 = new Vector2(mpos);
    this.start_pos = new Vector2(sarea.pos);
  }

  override on_pointermove(e: PointerEvent) {
    const dx = e.x - (this.start_mpos2[0] as number);
    const dy = e.y - (this.start_mpos2[1] as number);

    const sarea = this.sarea!;

    if (this.first) {
      this.start_mpos2 = new Vector2([e.x, e.y]);
      this.first = false;
      return;
    }

    sarea.pos[0] = (this.start_pos[0] as number) + dx;
    sarea.pos[1] = (this.start_pos[1] as number) + dy;

    sarea.loadFromPosSize();

    this.mpos.loadXY(e.x, e.y);
    super.on_pointermove(e);
  }

  on_pointerdown(e: PointerEvent) {
    // Presses during a drag are swallowed; the drag ends on pointerup.
  }

  /** Puts the area back where the drag found it. */
  protected override restore() {
    const sarea = this.sarea!;
    sarea.pos[0] = this.start_pos[0];
    sarea.pos[1] = this.start_pos[1];
    sarea.loadFromPosSize();
  }
}
