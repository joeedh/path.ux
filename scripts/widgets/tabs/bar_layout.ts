import { iconmanager, UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import type { Number2 } from "../../util/vectormath";
import { clampTabScroll, layoutTabRows } from "./rows";
import { debug } from "./shared";
import type { TabBar } from "./bar";
import type { TabItem } from "./item";

/** Lays out a bar's tabs: their sizes and places, the scroll range, and the canvas's own size. */
export function layoutTabs<CTX extends IContextBase>(bar: TabBar<CTX>) {
  if ((!bar.ctx || !bar.ctx.screen) && !bar.isDead()) {
    bar.doOnce(bar._layout);
  }

  const g = bar.g;

  if (debug) console.log("tab layout");

  const dpi = bar.getDPI();

  const font = bar._getFont();
  const tsize = font.size * dpi;

  g.font = font.genCSS(tsize);

  const axis = bar.horiz ? 0 : 1;

  const sidePad = bar.getDefault("TabSidePadding", undefined, 4) as number;
  const pad = sidePad * dpi + Math.ceil(tsize * 0.25);
  const hpad = bar.getDefault("TabPadding", undefined, 0.0) as number;

  let x = pad;
  const y = 0.0;

  let h = tsize + Math.ceil(tsize * 0.5) + hpad;
  const iconsize = iconmanager.getTileSize(bar.iconsheet);

  for (const tab of bar.tabs) {
    if (tab.icon !== undefined) {
      h = Math.max(h, iconsize + 4);
      break;
    }
  }

  //only a bar raised above its text's own height centres, so the desktop does not move
  const minHeight = (bar.getDefault("TabMinHeight", undefined, 0) as number) * dpi;
  bar._centred = bar.horiz && minHeight > h;
  h = Math.max(h, minHeight);

  const r2 = bar.canvas.getClientRects()[0];

  let rx = 0;
  let ry = 0;
  if (r2) {
    rx = r2.x; //r2.x - r1.x;
    ry = r2.y; //r2.y - r1.y;
  }

  const makeTabWatcher = (tab: TabItem<CTX>) => {
    if (tab.watcher) {
      clearInterval(tab.watcher.timer);
    }

    const watcher = () => {
      let dead = !bar.tabs.includes(tab);
      dead = dead || bar.isDead();

      if (dead) {
        if (tab.dom) tab.dom.remove();
        tab.dom = undefined;

        if (tab.watcher?.timer !== undefined) clearInterval(tab.watcher!.timer);
      }
    };

    tab.watcher = { timer: window.setInterval(watcher, 750) };
    return tab.watcher.timer;
  };

  let haveTabDom = false;
  for (const tab of bar.tabs) {
    if (tab.extra) {
      haveTabDom = true;
    }
  }

  if (haveTabDom && bar.ctx && bar.ctx.screen && !bar._size_cb) {
    bar._size_cb = () => {
      if (bar.isDead()) {
        bar.ctx.screen.removeEventListener("resize", bar._size_cb);
        bar._size_cb = undefined;
        return;
      }
      if (!bar.ctx) return;

      bar._layout();
      bar._redraw();
    };

    bar.ctx.screen.addEventListener("resize", bar._size_cb);
  }

  for (const tab of bar.tabs) {
    if (tab.extra && !tab.dom) {
      tab.dom = document.createElement("div");
      tab.dom.style["margin"] = tab.dom.style["padding"] = "0px";

      //XXX breaks mobile
      //let z = this.calcZ();
      //tab.dom.style["z-index"] = z - 1 - ti;

      document.body.appendChild(tab.dom);
      tab.dom.style["position"] = UIBase.PositionKey;
      tab.dom.style["display"] = "flex";
      tab.dom.style["flexDirection"] = bar.horiz ? "row" : "column";

      tab.dom.style["pointerEvents"] = "none";

      if (!bar.horiz) {
        tab.dom.style["width"] = tab.size[0] / dpi + "px";
        tab.dom.style["height"] = tab.size[1] / dpi + "px";
        tab.dom.style["left"] = rx + tab.pos[0] / dpi + "px";
        tab.dom.style["top"] = ry + tab.pos[1] / dpi + "px";
      } else {
        tab.dom.style["width"] = tab.size[0] / dpi + "px";
        tab.dom.style["height"] = tab.size[1] / dpi + "px";
        tab.dom.style["left"] = rx + tab.pos[0] / dpi + "px";
        tab.dom.style["top"] = ry + tab.pos[1] / dpi + "px";
      }

      const font = bar._getFont();
      tab.dom.style["font"] = font.genCSS();
      tab.dom.style["color"] = font.color;

      tab.dom.appendChild(tab.extra);

      //tab.dom.style["background-color"] = "red";

      makeTabWatcher(tab);
    }

    tab.textWidth = g.measureText(tab.name).width;
    let w = tab.textWidth;

    if (tab.extra) {
      w += tab.extraSize || tab.extra.getClientRects()[0].width;
    }

    if (tab.icon !== undefined) {
      w += iconsize;
    }

    if (tab.closable) {
      w += iconsize + Math.ceil(tsize * 0.25);
    }

    //tab.size = [0, 0];
    tab.size[axis] = w + pad * 2;
    tab.size[(axis ^ 1) as Number2] = h;
  }

  //don't interfere with tab dragging
  const dragging = (tab: TabItem<CTX>) => bar.tool !== undefined && tab === bar.tabs.active;

  const wrapExtent = bar._wrapExtent(dpi);
  let extent: number;

  if (wrapExtent !== undefined) {
    const sizes = bar.tabs.map((tab) => tab.size[axis]);
    const placed = layoutTabRows({ sizes, available: wrapExtent, pad });

    bar.rowCount = placed.rowCount;
    extent = placed.extent;

    //nothing is hidden along the axis once it wraps, so any scroll left over from before
    //would be an offset with no way to undo it
    bar.scrollPos = 0;
    bar.scrollContent = extent;
    bar.scrollVisible = extent;

    for (let i = 0; i < bar.tabs.length; i++) {
      const tab = bar.tabs[i];
      tab.row = placed.rows[i];

      if (!dragging(tab)) {
        tab.pos[axis] = placed.offsets[i];
        tab.pos[(axis ^ 1) as Number2] = y + tab.row * h;
      }
    }
  } else {
    bar.rowCount = 1;

    for (const tab of bar.tabs) {
      tab.row = 0;

      if (!dragging(tab)) {
        tab.pos[axis] = x;
        tab.pos[(axis ^ 1) as Number2] = y;
      }

      x += tab.size[axis];
    }

    extent = x + pad;

    const visible = bar._scrollExtent(dpi);

    bar.scrollContent = extent;
    bar.scrollVisible = visible === undefined ? extent : Math.min(visible, extent);
    bar.scrollPos = clampTabScroll(bar.scrollPos, bar.scrollContent, bar.scrollVisible);

    if (bar.scrollPos !== 0) {
      for (const tab of bar.tabs) {
        if (!dragging(tab)) {
          tab.pos[axis] -= bar.scrollPos;
        }
      }
    }

    //the canvas is the window rather than the contents: what runs past its end is clipped
    //by the canvas itself, which is how the bar scrolls without drawing a scrollbar
    extent = bar.scrollVisible;
  }

  for (const tab of bar.tabs) {
    if (tab.closable) {
      const cpad = Math.ceil(tsize * 0.25);
      const cx = tab.pos[0] + tab.size[0] - iconsize - cpad;
      const cy = tab.pos[1] + (tab.size[1] - iconsize) * 0.5;
      tab.closeRect = { x: cx, y: cy, w: iconsize, h: iconsize };
    } else {
      tab.closeRect = undefined;
    }
  }

  const along = ~~extent / dpi;
  const across = ~~(h * bar.rowCount) / dpi;

  if (bar.horiz) {
    bar.canvas.style["width"] = along + "px";
    bar.canvas.style["height"] = across + "px";
  } else {
    bar.canvas.style["height"] = along + "px";
    bar.canvas.style["width"] = across + "px";
  }

  for (const tab of bar.tabs) {
    tab.setCSS();
  }

  //this.canvas.width = x;
}
