// Helpers the colour widgets share. Never re-exported, so none of it reaches the pathux barrel

import { Vector4 } from "../../path-controller/util/vectormath";
import { validateCSSColor, css2color } from "../../core/ui_base";
import cconst from "../../config/const";
import type { IContextBase } from "../../core/context_base";
import type { HueField, SatValField } from "./fields";
import type { ColorPicker } from "./picker";

export interface ColorWidget {
  beginUndoStep(): void;
  getRGBA(): Vector4;
  setRGBA(color: number[] | Vector4): void;
}

/* shared methods for clipboard handling */
export function colorClipboardCopy<CTX extends IContextBase = IContextBase>(
  this: HueField | SatValField | ColorPicker<CTX>
): void {
  const rgba = this.getRGBA();

  const r = rgba[0] * 255;
  const g = rgba[1] * 255;
  const b = rgba[2] * 255;
  const a = rgba[3];

  const data = `rgba(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)}, ${a.toFixed(4)})`;
  //cconst.setClipboardData("color", "text/css", data);

  cconst.setClipboardData("color", "text/plain", data);
}

export function colorClipboardPaste<CTX extends IContextBase = IContextBase>(
  this: HueField | SatValField | ColorPicker<CTX>
): void {
  const entry = cconst.getClipboardData("text/plain");

  if (!entry || !validateCSSColor("" + entry.data)) {
    // || data.mime !== "text/css") {
    return;
  }

  let color: Vector4 | undefined;

  try {
    color = css2color(entry.data);
  } catch (error) {
    //not a color
    const err = error as Error;
    console.log(err.stack);
    console.log(err.message);
  }

  if (color) {
    this.beginUndoStep();
    this.setRGBA(Array.from(color));
  }
}

/** The parts of a hue or sat/val field that a drag's restore touches. */
interface HsvaField {
  hsva: Vector4;
  _onchange: ((hsva?: Vector4) => void) | undefined;
  _redraw(): void;
  popModal(): void;
}

/**
 * Keeps `field`'s colour from the press. Returns the restore that Escape and a cancelled pointer
 * call: it ends the drag and writes the kept colour back.
 */
export function restoreOnCancel(field: HsvaField): () => void {
  const start = new Vector4(field.hsva);
  return () => {
    field.popModal();
    field.hsva.load(start);
    field._onchange?.(field.hsva);
    field._redraw();
  };
}
