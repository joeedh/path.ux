import * as ui_base from "../../core/ui_base";
import { color2css, css2color } from "../../core/ui_theme";
import type { Vector4 } from "../../path-controller/util/vectormath";
import type { IContextBase } from "../../core/context_base";
import type { CSSFont } from "../../core/cssfont";
import type { NumSlider } from "./roller";

/** Draws a roller slider's canvas: its box, its label and its two arrows. */
export function drawRoller<CTX extends IContextBase>(slider: NumSlider<CTX>, fromCSS?: boolean) {
  if (!fromCSS) {
    slider.setCSS(undefined, true);
  }

  if (!slider._laidOut && slider.dom.isConnected && slider._defersDraws()) {
    slider._drawPending = true;
    slider._watchLayout();
    return;
  }
  slider._drawPending = false;

  const g = slider.g;
  const canvas = slider.dom;
  const disabled = slider.disabled;

  /* Fallback on BoxHighlight for backwards compatibility with
   * old themes. */
  //setMpos caches overArrow on every pointer event; calling overArrow here would read
  //layout on each redraw, forcing a synchronous layout per slider during builds
  const over = !slider._modaldata ? slider._last_overarrow : 0;

  let subkey = undefined;
  const pressed = slider._pressed && !over;

  if (slider._highlight && pressed) {
    subkey = "highlight-pressed";
  } else if (slider._highlight) {
    subkey = "highlight";
  } else if (pressed) {
    subkey = "pressed";
  }

  const getDefault = <T extends ui_base.DefaultTypes>(
    key: string,
    backupval?: T,
    subkey2: string | undefined = subkey
  ): T => {
    /* Have highlight-pressed fall back to pressed. */
    if (subkey2 === "highlight-pressed" && !slider.hasClassSubDefault(subkey2, key, false)) {
      return slider.getSubDefault<T>("pressed", key, undefined, backupval);
    }

    if (!subkey2) {
      return slider.getDefault<T>(key, undefined, backupval);
    } else {
      return slider.getSubDefault<T>(subkey2, key, undefined, backupval);
    }
  };

  let r = getDefault<number>("border-radius");
  if (slider.integer) {
    r *= 0.25;
  }

  const boxbg = getDefault<string>("background-color")!;

  ui_base.drawRoundBox(
    slider,
    slider.dom,
    slider.g,
    undefined,
    undefined,
    r,
    "fill",
    disabled ? getDefault<string>("DisabledBG") : boxbg
  );
  ui_base.drawRoundBox(
    slider,
    slider.dom,
    slider.g,
    undefined,
    undefined,
    r,
    "stroke",
    disabled ? (getDefault("DisabledBG") as string) : (getDefault("border-color") as string)
  );

  const ts = (getDefault("DefaultText") as { size: number }).size;
  const text = slider._genLabel();

  const cx = ts + slider._getArrowSize();
  const cy = (slider.dom as HTMLCanvasElement).height / 2;

  slider.dom.font = undefined;

  g.save();

  const th = Math.PI * 0.5;

  if (slider.vertical) {
    g.rotate(th);

    ui_base.drawText(slider, cx, -ts * 0.5, text, {
      canvas: slider.dom,
      g     : slider.g,
      size  : ts,
      font  : getDefault("DefaultText") as unknown as CSSFont | string | undefined,
    });
    g.restore();
  } else {
    ui_base.drawText(slider, cx, cy + ts / 2, text, {
      canvas: slider.dom,
      g     : slider.g,
      size  : ts,
      font  : getDefault("DefaultText") as unknown as CSSFont | string | undefined,
    });
  }

  const parseArrowColor = (arrowcolor: string): string => {
    arrowcolor = arrowcolor.trim();
    if (arrowcolor.endsWith("%")) {
      arrowcolor = arrowcolor.slice(0, arrowcolor.length - 1).trim();

      const perc = parseFloat(arrowcolor) / 100.0;
      const c = css2color(slider.getDefault("background-color") as string);

      let f = (c[0] + c[1] + c[2]) * perc;

      f = ~~(f * 255);
      arrowcolor = `rgba(${f},${f},${f},0.95)`;
    }
    return arrowcolor;
  };

  let arrowcolor_base: string;

  arrowcolor_base = slider.getDefault("arrow-color", undefined, "orange") as string;
  arrowcolor_base = parseArrowColor(arrowcolor_base);

  let arrowcolorValue: string | Vector4;

  if (slider._pressed && slider._highlight) {
    arrowcolorValue = (slider.getSubDefault(
      "highlight-pressed",
      "arrow-color",
      undefined,
      undefined,
      false
    ) ?? "") as string;

    if (!arrowcolorValue) {
      arrowcolorValue = (slider.getSubDefault("pressed", "arrow-color") ?? "") as string;
    }

    if (!arrowcolorValue) {
      arrowcolorValue = "33%";
    }
  } else if (slider._pressed) {
    arrowcolorValue = (slider.getSubDefault("pressed", "arrow-color", "arrow-color", "33%") ??
      "") as string;
  } else if (slider._highlight) {
    if (!slider.hasClassSubDefault("highlight", "arrow-color", false)) {
      if (slider.hasClassSubDefault("highlight", "background-color", false)) {
        arrowcolorValue = (slider.getSubDefault("highlight", "background-color") ?? "") as string;
      } else {
        arrowcolorValue = (slider.getDefault("BoxHighlight") ?? "") as string;
      }

      const colorVector = css2color(arrowcolorValue as string);
      const base = css2color(
        (slider.getSubDefault("pressed", "arrow-color", undefined, "33%") ?? "") as string
      );

      colorVector.interp(base, 0.25);
      arrowcolorValue = color2css(colorVector);
    } else {
      arrowcolorValue = (slider.getSubDefault("highlight", "arrow-color") ?? "") as string;
    }
  } else {
    arrowcolorValue = (getDefault("arrow-color", "33%") ?? "") as string;
  }

  if (slider._pressed) {
    //      arrowcolorValue = slider.getSubDefault("pressed", "arrow-color");
  }

  const arrowcolor = parseArrowColor(arrowcolorValue as string);
  const d = 7;
  const w = canvas.width;
  const h = canvas.height;
  const sz = slider._getArrowSize();

  if (slider.vertical) {
    g.beginPath();
    g.moveTo(w * 0.5, d);
    g.lineTo(w * 0.5 + sz * 0.5, d + sz);
    g.lineTo(w * 0.5 - sz * 0.5, d + sz);

    g.fillStyle = over < 0 ? arrowcolor : arrowcolor_base;
    g.fill();

    g.beginPath();
    g.moveTo(w * 0.5, h - d);
    g.lineTo(w * 0.5 + sz * 0.5, h - sz - d);
    g.lineTo(w * 0.5 - sz * 0.5, h - sz - d);

    g.fillStyle = over > 0 ? arrowcolor : arrowcolor_base;
    g.fill();
  } else {
    g.beginPath();
    g.moveTo(d, h * 0.5);
    g.lineTo(d + sz, h * 0.5 + sz * 0.5);
    g.lineTo(d + sz, h * 0.5 - sz * 0.5);

    g.fillStyle = over < 0 ? arrowcolor : arrowcolor_base;
    g.fill();

    g.beginPath();
    g.moveTo(w - d, h * 0.5);
    g.lineTo(w - sz - d, h * 0.5 + sz * 0.5);
    g.lineTo(w - sz - d, h * 0.5 - sz * 0.5);

    g.fillStyle = over > 0 ? arrowcolor : arrowcolor_base;
    g.fill();
  }

  g.fill();
}
