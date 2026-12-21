import { iconmanager, type UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import type { CSSFont } from "../../core/cssfont";
import type { Number2 } from "../../util/vectormath";
import { Icons } from "../../icon_enum";
import { debug } from "./shared";
import type { TabBar } from "./bar";
import type { TabItem } from "./item";

/** Draws a bar's tabs onto its canvas. */
export function drawTabs<CTX extends IContextBase>(bar: TabBar<CTX>) {
  const g = bar.g;

  const activecolor = bar.getDefault("TabActive") || "rgba(0,0,0,0)";

  if (debug) console.log("tab draw");

  g.clearRect(0, 0, bar.canvas.width, bar.canvas.height);

  const dpi = bar.getDPI();
  const font = bar._getFont();

  let tsize = font.size;
  const iconsize = iconmanager.getTileSize(bar.iconsheet);

  tsize = tsize * dpi;
  g.font = font.genCSS(tsize);

  // the theme gives CSS pixels, and the canvas is drawn in device pixels
  g.lineWidth = (bar.getDefault("TabStrokeWidth", undefined, 2) as number) * dpi;
  g.strokeStyle = bar.getDefault("TabStrokeStyle1") as string;

  const r = bar.r * dpi;
  bar._layout();
  let tab: TabItem<CTX> | undefined;

  const centred = bar._centred;
  g.textBaseline = centred ? "middle" : "alphabetic";

  //the label's baseline: under the text's top, or the middle of a tab raised to its minimum
  const labelY = (t: TabItem<CTX>) => (centred ? t.pos[1] + t.size[1] * 0.5 : t.pos[1] + tsize);
  const iconY = (t: TabItem<CTX>) => (centred ? t.pos[1] + (t.size[1] - iconsize) * 0.5 : t.pos[1]);

  const draw_text = (name: string, x2: number, y2: number) => {
    const hpad = bar.getDefault("TabPadding", undefined, 0.0) as number;
    if (centred) {
      //centring already accounts for the padding
    } else if (bar.horiz) {
      y2 += hpad * 0.5;
    } else {
      y2 -= hpad * 0.5;
    }

    g.fillText(tab!.name, x2, y2);
  };

  const draw_close = (t: TabItem<CTX>) => {
    if (!t.closable || !t.closeRect) return;
    iconmanager.canvasDraw(
      bar as unknown as UIBase,
      bar.canvas,
      g,
      Icons.TINY_X,
      t.closeRect.x,
      t.closeRect.y,
      bar.iconsheet
    );
  };

  let ti = -1;
  for (tab of bar.tabs) {
    ti++;

    if (tab === bar.tabs.active) continue;

    const x = tab.pos[0];
    const y = tab.pos[1];
    const w = tab.size[0];
    const h = tab.size[1];
    const tw = tab.textWidth;

    //on a vertical bar the label is drawn rotated, in a frame whose origin is the row —
    //`x` is then the row offset and reaches the drawing through that frame, not through
    //the along-bar coordinates below.
    const along = bar.horiz ? x : 0;

    let x2 = along + (tab.size[(Number(bar.horiz) ^ 1) as Number2] - tw) * 0.5;
    const y2 = labelY(tab);

    if (tab === bar.tabs.highlight) {
      const p = 2;

      g.beginPath();
      g.rect(x + p, y + p, w - p * 2, h - p * 2);
      g.fillStyle = bar.getDefault("TabHighlight") as string;
      g.fill();
    }

    g.fillStyle = bar.getDefault<CSSFont>("TabText").color;

    if (!bar.horiz) {
      const x3 = 0;
      const y3 = y2;

      g.save();
      g.translate(x, 0); //this tab's row
      g.translate(x3, y3);
      g.rotate(Math.PI / 2);
      g.translate(x3 - tsize, -y3 - tsize * 0.5);
    }

    if (tab.icon !== undefined) {
      const paddingRight = bar.getDefault("iconPaddingRight", undefined, 2) as number;

      iconmanager.canvasDraw(
        bar as unknown as UIBase,
        bar.canvas,
        g,
        tab.icon,
        along + paddingRight,
        iconY(tab),
        bar.iconsheet
      );
      x2 += iconsize + 4;
    }

    draw_text(tab.name, x2, y2);

    if (!bar.horiz) {
      g.restore();
    }

    draw_close(tab);

    const prev = bar.tabs[Math.max(ti - 1 + bar.tabs.length, 0)];
    const next = bar.tabs[Math.min(ti + 1, bar.tabs.length - 1)];

    //no divider after the last tab of a row — there is nothing on the far side of it
    const after = bar.tabs[ti + 1];
    const lastInRow = after?.row !== tab.row;

    if (!lastInRow && prev !== bar.tabs.active && next !== bar.tabs.active) {
      g.save();
      g.translate(bar.horiz ? 0 : x, bar.horiz ? y : 0); //this tab's row

      g.beginPath();
      if (bar.horiz) {
        g.moveTo(x + w, h - 5);
        g.lineTo(x + w, 5);
      } else {
        g.moveTo(w - 5, y + h);
        g.lineTo(5, y + h);
      }
      g.strokeStyle = bar.getDefault("TabStrokeStyle1") as string;
      g.stroke();

      g.restore();
    }
  }

  //draw active tab
  tab = bar.tabs.active;
  if (tab) {
    const x = tab.pos[0];
    const y = tab.pos[1];
    let w = tab.size[0];
    let h = tab.size[1];
    const tw = tab.textWidth;

    if (bar.horiz) {
      h += 2;
    } else {
      w += 2;
    }

    //see the same expression in the inactive loop above
    const along = bar.horiz ? x : 0;

    const x2 = along + (tab.size[(Number(bar.horiz) ^ 1) as Number2] - tw) * 0.5;
    const y2 = labelY(tab);

    if (tab === bar.tabs.active) {
      /*
      let x = !bar.horiz ? tab.y : tab.x;
      let y = !bar.horiz ? tab.x : tab.y;
      let w = !bar.horiz ? tab.size[1] : tab.size[0];
      let h = !bar.horiz ? tab.size[0] : tab.size[1];

      if (!bar.horiz) {
        //g.save();
        //g.translate(0, y);
        //g.rotate(Math.PI/16);
        //g.translate(0, -y);
      }//*/

      //the outline is drawn across the bar from `ypad` to `h`, which is the tab's own
      //depth rather than an absolute edge — so put the frame on this tab's row first
      g.save();
      g.translate(bar.horiz ? 0 : x, bar.horiz ? y : 0);

      g.beginPath();
      //g.lineWidth *= 5;
      const ypad = 2;

      g.strokeStyle = bar.getDefault("TabStrokeStyle2") as string;
      g.fillStyle = activecolor;
      const r2 = r * 1.5;

      if (bar.horiz) {
        g.moveTo(x - r, h);
        g.quadraticCurveTo(x, h, x, h - r);
        g.lineTo(x, r2);
        g.quadraticCurveTo(x, ypad, x + r2, ypad);
        g.lineTo(x + w - r2, ypad);
        g.quadraticCurveTo(x + w, ypad, x + w, r2);
        g.lineTo(x + w, h - r2);
        g.quadraticCurveTo(x + w, h, x + w + r, h);

        g.stroke();
        //
        g.closePath();
      } else {
        g.moveTo(w, y - r);
        g.quadraticCurveTo(w, y, w - r, y);
        ///*
        g.lineTo(r2, y);
        g.quadraticCurveTo(ypad, y, ypad, y + r2);
        g.lineTo(ypad, y + h - r2);
        g.quadraticCurveTo(ypad, y + h, r2, y + h);
        g.lineTo(w - r2, y + h);
        g.quadraticCurveTo(w, y + h, w, y + h + r);
        //*/
        g.stroke();
        //
        g.closePath();
      }

      const worig = g.lineWidth;

      g.lineWidth *= 0.5;

      g.fill();
      //g.stroke();

      g.lineWidth = worig;

      g.restore();

      if (!bar.horiz) {
        const x3 = 0;
        const y3 = y2;

        g.save();
        g.translate(x, 0); //this tab's row
        g.translate(x3, y3);
        g.rotate(Math.PI / 2);
        g.translate(-x3 - tsize, -y3 - tsize * 0.5);
      }

      const activeText = bar.getDefault("TabActiveText") as string | undefined;
      g.fillStyle = activeText || bar.getDefault<CSSFont>("TabText").color;

      draw_text(tab.name, x2, y2);

      if (!bar.horiz) {
        g.restore();
      }

      draw_close(tab);
    }
  }
}
