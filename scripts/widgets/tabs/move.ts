import * as events from "../../path-controller/util/events";
import { keymap } from "../../path-controller/util/events";
import type { IContextBase } from "../../core/context_base";
import { UIBase } from "../../core/ui_base";
import { Vector2 } from "../../util/vectormath";
import type { TabBar } from "./bar";
import { debug } from "./shared";
import type { TabItem } from "./item";

export class ModalTabMove<CTX extends IContextBase = IContextBase> extends events.EventHandler {
  dom: HTMLElement | UIBase<CTX>;
  tab: TabItem<CTX>;
  tbar: TabBar<CTX>;
  first: boolean;

  droptarget: Element | undefined | null;
  start_mpos: Vector2;
  mpos: [number, number] | undefined;

  dragtab: TabItem<CTX> | undefined;
  dragstate: boolean;
  finished: boolean;
  /** The tab order the drag found, which Escape and a cancelled pointer put back. */
  startOrder: TabItem<CTX>[];
  dragevent?: DragEvent;
  dragimg?: ImageData;
  dragcanvas?: HTMLCanvasElement & { visibleToPick?: boolean };
  drag_g?: CanvasRenderingContext2D | null;

  constructor(tab: TabItem<CTX>, tbar: TabBar<CTX>, dom: HTMLElement | UIBase<CTX>) {
    super();

    this.dom = dom;
    this.tab = tab;
    this.tbar = tbar;
    this.first = true;

    this.droptarget = undefined;
    this.start_mpos = new Vector2();
    this.mpos = undefined;

    this.dragtab = undefined;
    this.dragstate = false;
    this.finished = false;
    this.startOrder = tbar.tabs.slice();
  }

  /** Puts the tabs back in the order the drag found them, then ends the drag. */
  cancel() {
    const tabs = this.tbar.tabs;
    const order = this.startOrder;

    if (tabs.length === order.length && order.every((tab) => tabs.includes(tab))) {
      for (let i = 0; i < order.length; i++) {
        tabs[i] = order[i];
      }
    }

    this.finish();
  }

  finish() {
    if (debug) if (debug) console.log("finish");

    if (this.finished) {
      return;
    }

    this.finished = true;

    if (this.tbar.tool === this) {
      this.tbar.tool = undefined;
    }

    this.popModal();
    this.tbar.update(true);
  }

  popModal() {
    if (this.dragcanvas !== undefined) {
      this.dragcanvas.remove();
    }
    const ret = super.popModal();

    this.tab.sendEvent("tabdragend");

    return ret;
  }

  on_pointerenter(e: PointerEvent) {}

  on_pointerleave(e: PointerEvent) {}

  on_pointerstart(e: PointerEvent) {}

  on_pointerend(e: PointerEvent) {}

  on_pointerdown(e: PointerEvent) {
    this.finish();
  }

  on_pointercancel(e: PointerEvent) {
    this.cancel();
  }

  on_pointerup(e: PointerEvent) {
    this.finish();
  }

  on_pointermove(e: PointerEvent) {
    return this._on_move(e, e.x, e.y);
  }

  _dragstate(e: PointerEvent, x: number, y: number) {
    this.dragcanvas!.style["left"] = x + "px";
    this.dragcanvas!.style["top"] = y + "px";

    const ctx = this.tbar.ctx;
    const screen = ctx.screen;
    const elem = screen.pickElement(x, y);

    if (elem !== this.droptarget) {
      let e2 = new DragEvent("dragexit", this.dragevent);
      if (this.droptarget) {
        this.droptarget.dispatchEvent(e2);
      }

      e2 = new DragEvent("dragover", this.dragevent);
      this.droptarget = elem as unknown as Element;
      if (elem) {
        elem.dispatchEvent(e2);
      }
    }
  }

  _on_move(e: PointerEvent, x: number, y: number) {
    const r = this.tbar.getClientRects()[0];
    const dpi = UIBase.getDPI();

    if (r === undefined) {
      //element was removed during/before move
      this.finish();
      return;
    }

    if (this.dragstate) {
      this._dragstate(e, x, y);
      return;
    }

    x -= r.x;
    y -= r.y;

    let dx;
    let dy;

    x *= dpi;
    y *= dpi;

    if (this.first) {
      this.first = false;
      this.start_mpos[0] = x;
      this.start_mpos[1] = y;
    }
    if (this.mpos === undefined) {
      this.mpos = [0, 0];
      dx = dy = 0;
    } else {
      dx = x - this.mpos[0];
      dy = y - this.mpos[1];
    }

    if (debug) console.log(x, y, dx, dy);

    const tab = this.tab;
    const tbar = this.tbar;
    const axis = tbar.horiz ? 0 : 1;
    const wrapped = tbar.rowCount > 1;
    let disty;

    if (tbar.horiz) {
      tab.pos[0] += dx;
      if (wrapped) tab.pos[1] += dy; //the tab has to be able to reach the other rows
      disty = Math.abs(y - this.start_mpos[1]);
    } else {
      tab.pos[1] += dy;
      if (wrapped) tab.pos[0] += dx;
      disty = Math.abs(x - this.start_mpos[0]);
    }

    const limit = 50;
    const csize = tbar.horiz ? this.tbar.canvas.width : this.tbar.canvas.height;
    const cross = tbar.horiz ? this.tbar.canvas.height : this.tbar.canvas.width;

    //a wrapped bar is as deep as its rows are tall, so crossing to the bottom row must not
    //read as dragging the tab out of the bar
    const crossLimit = limit * 1.5 + (wrapped ? cross : 0);

    let dragok = tab.pos[axis] + tab.size[axis] < -limit || tab.pos[axis] >= csize + limit;
    dragok = dragok || disty > crossLimit;
    dragok = dragok && (this.tbar.draggable || Boolean(this.tbar.getAttribute("draggable")));

    //console.log(dragok, disty, this.tbar.draggable);

    if (dragok) {
      this.dragstate = true;
      this.dragevent = new DragEvent("dragstart", {
        dataTransfer: new DataTransfer(),
      });

      this.dragtab = tab;
      const g = this.tbar.g;
      this.dragimg = g.getImageData(~~tab.pos[0], ~~tab.pos[1], ~~tab.size[0], ~~tab.size[1]);
      this.dragcanvas = document.createElement("canvas");
      const g2 = (this.drag_g = this.dragcanvas.getContext("2d"))!;

      this.dragcanvas.visibleToPick = false;
      this.dragcanvas.width = ~~tab.size[0];
      this.dragcanvas.height = ~~tab.size[1];
      this.dragcanvas.style["width"] = tab.size[0] / dpi + "px";
      this.dragcanvas.style["height"] = tab.size[1] / dpi + "px";
      this.dragcanvas.style["position"] = UIBase.PositionKey;
      this.dragcanvas.style["left"] = e.x + "px";
      this.dragcanvas.style["top"] = e.y + "px";
      this.dragcanvas.style["zIndex"] = "500";
      document.body.appendChild(this.dragcanvas);
      g2.putImageData(this.dragimg, 0, 0);

      this.tbar.dispatchEvent(this.dragevent);

      return;
    }

    if (wrapped) {
      //Across rows the along-bar positions restart at the left of every row, so comparing
      //the dragged tab against its array neighbours says nothing. Swap with whatever tab
      //the pointer is over instead: after the swap that tab has taken the dragged tab's
      //slot, which is not where the pointer is, so nothing swaps again until the pointer
      //crosses another tab.
      const under = tbar.tabAt(x, y, tab);

      if (under?.movable) {
        tbar.swapTabs(tab, under);
      }
    } else {
      const ti = tbar.tabs.indexOf(tab);
      const next = ti < tbar.tabs.length - 1 ? tbar.tabs[ti + 1] : undefined;
      const prev = ti > 0 ? tbar.tabs[ti - 1] : undefined;

      if (next !== undefined && next.movable && tab.pos[axis] > next.pos[axis]) {
        tbar.swapTabs(tab, next);
      } else if (
        prev !== undefined &&
        prev.movable &&
        tab.pos[axis] < prev.pos[axis] + prev.size[axis] * 0.5
      ) {
        tbar.swapTabs(tab, prev);
      }
    }

    tbar.update(true);

    this.mpos[0] = x;
    this.mpos[1] = y;

    const e2 = tab.sendEvent("tabdragmove", e);

    if (e2.defaultPrevented) {
      this.finish();
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (debug) console.log(e.keyCode);

    switch (e.keyCode) {
      case keymap.Escape:
        this.cancel();
        break;
      case keymap.Space: //space
      case keymap.Enter: //enter
      case keymap.Tab: //tab
        this.finish();
        break;
    }
  }
}
