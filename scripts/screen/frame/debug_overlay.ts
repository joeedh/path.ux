import cconst from "../../config/const";
import { UIBase } from "../../core/ui_base";
import { Vector2, type Number2 } from "../../path-controller/util/vectormath";
import type { Screen } from "../FrameManager";

type AnyScreen = Screen<any, any>;

/** Draws the borders, and labels each vert and half-edge, while `DEBUG.screenborders` is on. */
export function updateDebugBoxes(screen: AnyScreen) {
  if (cconst.DEBUG.screenborders) {
    const overlay = screen._get_debug_overlay() as any;
    overlay.clear();

    for (const b of screen.screenborders) {
      overlay.line(b.v1, b.v2, "red");
    }
    const del = [];
    for (const child of document.body.childNodes) {
      if (child instanceof HTMLElement && child.getAttribute("class") === "__debug") {
        del.push(child);
      }
    }
    for (const n of del) {
      n.remove();
    }

    const box = (x: number, y: number, s: number, text: string, color = "red") => {
      x -= s * 0.5;
      y -= s * 0.5;

      x = Math.min(Math.max(x, 0.0), screen.size[0] - s);
      y = Math.min(Math.max(y, 0.0), screen.size[1] - s);

      let ret = UIBase.createElement("div");
      ret.setAttribute("class", "__debug");

      ret.style["position"] = UIBase.PositionKey;
      ret.style["left"] = x + "px";
      ret.style["top"] = y + "px";
      ret.style["height"] = s + "px";
      ret.style["width"] = s + "px"; //"200px";
      ret.style["zIndex"] = "1000";
      ret.style["pointerEvents"] = "none";
      ret.style["padding"] = ret.style["margin"] = "0px";
      ret.style["display"] = "float";
      ret.style["backgroundColor"] = color;
      document.body.appendChild(ret);

      const colors = ["orange", "black", "white"];

      for (let i = 2; i >= 0; i--) {
        ret = UIBase.createElement("div");

        ret.setAttribute("class", "__debug");

        ret.style["position"] = UIBase.PositionKey;
        ret.style["left"] = x + "px";
        ret.style["top"] = y + "px";
        ret.style["height"] = s + "px";
        ret.style["width"] = "250px"; //"200px";
        ret.style["zIndex"] = "" + (1005 - i - 1);
        ret.style["pointerEvents"] = "none";
        ret.style["color"] = colors[i];

        const style = ret.style as any;
        const w = i * 2;
        style["-webkit-text-stroke-width"] = w + "px";
        style["-webkit-text-stroke-color"] = colors[i];
        style["text-stroke-width"] = w + "px";
        style["text-stroke-color"] = colors[i];

        ret.style["padding"] = ret.style["margin"] = "0px";
        ret.style["display"] = "float";
        ret.style["backgroundColor"] = "rgba(0,0,0,0)";
        ret.innerText = "" + text;
        document.body.appendChild(ret);
      }
    };

    for (const v of screen.screenverts) {
      box(v[0], v[1], 10 * v.borders.length, "" + v.borders.length, "rgba(255,0,0,0.5)");
    }

    for (const b of screen.screenborders) {
      for (const he of b.halfedges) {
        const txt = `${he.side}, ${b.sareas.length}, ${b.halfedges.length}`;
        const p = new Vector2(b.v1).add(b.v2).mulScalar(0.5);
        const size = 10 * b.halfedges.length;

        const wadd = 25 + size * 0.5;
        const axis = ((b.horiz ? 1 : 0) & 1) as unknown as Number2;

        if (p[axis] > he.sarea.pos[axis]) {
          p[axis] -= wadd;
        } else {
          p[axis] += wadd;
        }
        box(p[0], p[1], size, txt, "rgba(155,255,75,0.5)");
      }
    }
  }
}
