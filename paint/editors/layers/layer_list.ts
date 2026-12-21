import {
  UIBase,
  getIconManager,
  isMobileUI,
  reportIfRefused,
  type CSSFont,
  type ContextLike,
  type IContextBase,
  type ToolOp,
  type UIBaseDefinition,
} from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import type { PaintDocument } from "../../model/document";
import { RasterLayer, VectorLayer, type Layer } from "../../model/layer";
import type { Shape } from "../../model/shape";
import { SelectModes, SelectShapesOp } from "../../ops/shape_ops";

/** The icon sheet the list draws from: the library's small sheet. */
const SHEET = 0;

/** Gives a row's parts the help the touch shell's picker shows. The desktop shows no tooltip here. */
function explain(text: string, ...parts: HTMLElement[]) {
  if (isMobileUI()) {
    for (const part of parts) {
      part.title = text;
    }
  }
}

/**
 * The document's layers, top first, one row each: a visibility toggle, a lock toggle, the
 * layer's type and its name. A click makes a layer active and a double-click renames it.
 * A vector layer's row opens to show its shapes, top first; a click on one selects it, with
 * Shift to toggle. Every change goes through a command or an undoable datapath set.
 */
export class LayerList<CTX extends IContextBase = IContextBase> extends UIBase<CTX> {
  private _list: HTMLDivElement;
  private _key = "";
  // the id of the layer whose name is being edited
  private _renaming: number | undefined;
  // vector layers whose shape rows are closed
  private _closed = new Set<number>();

  constructor() {
    super();

    this._list = document.createElement("div");
    this._list.style.display = "flex";
    this._list.style.flexDirection = "column";
    this.shadow.appendChild(this._list);
  }

  static define(): UIBaseDefinition {
    return {
      tagname: "paint-layer-list-x",
      style  : "paintlayers",
    };
  }

  get doc(): PaintDocument | undefined {
    return (this.ctx as unknown as { doc?: PaintDocument } | undefined)?.doc;
  }

  /** The id of the layer whose name is being edited, or -1 when none is. */
  get renaming(): number {
    return this._renaming ?? -1;
  }

  /** Opens the name field of layer `id`, as a double-click on its row does. */
  startRename(id: number) {
    this._setRenaming(id);
  }

  private _setRenaming(id: number | undefined) {
    this._renaming = id;
    // the list's editor is one entry of layersEditors, and the list does not know which
    this.ctx?.api.notifyChange("layersEditors");
  }

  init() {
    super.init();
    this.useDataPathUndo = true;
    this.style.display = "block";
  }

  setCSS() {
    super.setCSS();
    this._list.style.gap = `${this.getDefault("RowGap") as number}px`;
    this._list.style.background = this.getDefault("ListBG") as string;
    this._key = "";
  }

  update() {
    super.update();

    const doc = this.doc;
    const key = doc
      ? [
          doc.activeLayer,
          this._renaming,
          doc.selection.join(),
          [...this._closed].join(),
          ...doc.layers.map((l) => {
            const shapes = l instanceof VectorLayer ? l.shapes.map((s) => s.id).join() : "";
            return `${l.id}:${l.name}:${l.visible}:${l.locked}:${shapes}`;
          }),
        ].join("|")
      : "";

    if (key !== this._key) {
      this._key = key;
      this.rebuild();
    }
  }

  /** Builds every row again from the document. */
  rebuild() {
    this._list.textContent = "";
    const doc = this.doc;
    if (!doc) {
      return;
    }

    const selected = new Set(doc.selection);
    for (const layer of doc.layers.slice().reverse()) {
      this._list.appendChild(this._makeRow(layer, layer.id === doc.activeLayer));

      if (layer instanceof VectorLayer && !this._closed.has(layer.id)) {
        for (const shape of layer.shapes.slice().reverse()) {
          this._list.appendChild(this._makeShapeRow(shape, selected.has(shape.id)));
        }
      }
    }
  }

  private _makeShapeRow(shape: Shape, selected: boolean) {
    const height = this.getDefault("ShapeRowHeight") as number;
    const pad = this.getDefault("RowPadding") as number;
    const bg = this.getDefault(selected ? "ShapeSelectedBG" : "RowBG") as string;

    const row = document.createElement("div");
    row.setAttribute("data-shape-id", "" + shape.id);
    row.setAttribute("aria-selected", selected ? "true" : "false");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.height = `${height}px`;
    row.style.padding = `0px ${pad}px 0px ${this.getDefault("ShapeIndent") as number}px`;
    row.style.background = bg;
    row.style.cursor = "default";
    row.style.userSelect = "none";

    if (!selected) {
      const hover = this.getDefault("RowHover") as string;
      row.addEventListener("pointerenter", () => (row.style.background = hover));
      row.addEventListener("pointerleave", () => (row.style.background = bg));
    }

    const name = document.createElement("div");
    name.textContent = `${shape.typeName} ${shape.id}`;
    name.style.flexGrow = "1";
    name.style.overflow = "hidden";
    name.style.textOverflow = "ellipsis";
    name.style.whiteSpace = "nowrap";
    name.style.font = (this.getDefault("ShapeRowFont") as CSSFont).genCSS();
    name.style.color = this.getDefault(selected ? "ShapeSelectedText" : "RowText") as string;
    row.appendChild(name);
    explain("Tap to select this shape alone.", row, name);
    // a finger has no Shift, so on a phone each shape row has a box that toggles it (design Q8)
    if (isMobileUI()) {
      row.appendChild(this._makeCheck(shape, selected));
    }

    row.addEventListener("click", (e) => {
      const mode = e.shiftKey ? SelectModes.TOGGLE : SelectModes.SET;
      this._run(SelectShapesOp.of([shape.id], mode));
    });
    return row;
  }

  // the touch shell's check box: adds a shape to the selection or takes it out, as Shift+click
  private _makeCheck(shape: Shape, selected: boolean) {
    const size = this.getDefault("CheckSize") as number;
    const hit = this.getDefault("ToggleHit") as number;
    const box = document.createElement("div");
    box.setAttribute("data-toggle", "select");
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", selected ? "true" : "false");
    box.title = selected
      ? "Take this shape out of the selection"
      : "Add this shape to the selection";
    Object.assign(box.style, {
      width         : `${hit}px`,
      height        : `${hit}px`,
      minWidth      : `${hit}px`,
      display       : "flex",
      alignItems    : "center",
      justifyContent: "center",
    });

    const mark = document.createElement("div");
    const border = this.getDefault(selected ? "CheckOnBG" : "CheckBorder") as string;
    Object.assign(mark.style, {
      width       : `${size}px`,
      height      : `${size}px`,
      boxSizing   : "border-box",
      border      : `2px solid ${border}`,
      borderRadius: `${this.getDefault("border-radius") as number}px`,
      background  : selected ? (this.getDefault("CheckOnBG") as string) : "transparent",
      color       : this.getDefault("CheckMark") as string,
      textAlign   : "center",
      lineHeight  : `${size - 4}px`,
      font        : (this.getDefault("ShapeRowFont") as CSSFont).genCSS(),
    });
    mark.textContent = selected ? "\u2713" : "";
    box.appendChild(mark);

    box.addEventListener("click", (e) => {
      e.stopPropagation();
      this._run(SelectShapesOp.of([shape.id], SelectModes.TOGGLE));
    });
    return box;
  }

  // the control that opens and closes a vector layer's shape rows
  private _makeDisclosure(layer: VectorLayer, active: boolean) {
    const closed = this._closed.has(layer.id);
    const size = this.getDefault("ToggleSize") as number;
    const hit = this.getDefault("ToggleHit") as number;
    const div = document.createElement("div");
    div.textContent = closed ? "\u25B8" : "\u25BE";
    div.title = closed ? "Show this layer's shapes" : "Hide this layer's shapes";
    div.setAttribute("data-toggle", "open");
    div.setAttribute("role", "button");
    div.style.width = div.style.minWidth = `${Math.max(size, hit)}px`;
    div.style.textAlign = "center";
    div.style.font = (this.getDefault("RowFont") as CSSFont).genCSS();
    div.style.color = this.getDefault(active ? "RowActiveText" : "RowDimText") as string;
    if (hit > size) {
      // the line is the target's height, which centres the glyph in it
      div.style.lineHeight = `${hit}px`;
    }

    div.addEventListener("click", (e) => {
      e.stopPropagation();
      if (closed) {
        this._closed.delete(layer.id);
      } else {
        this._closed.add(layer.id);
      }
    });
    div.addEventListener("dblclick", (e) => e.stopPropagation());
    return div;
  }

  private _makeRow(layer: Layer, active: boolean) {
    const height = this.getDefault("RowHeight") as number;
    const pad = this.getDefault("RowPadding") as number;
    const bg = this.getDefault(active ? "RowActiveBG" : "RowBG") as string;

    const row = document.createElement("div");
    row.setAttribute("data-layer-id", "" + layer.id);
    row.setAttribute("aria-selected", active ? "true" : "false");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.gap = `${pad}px`;
    row.style.height = `${height}px`;
    row.style.padding = `0px ${pad}px`;
    row.style.background = bg;
    row.style.cursor = "default";
    row.style.userSelect = "none";

    if (!active) {
      const hover = this.getDefault("RowHover") as string;
      row.addEventListener("pointerenter", () => (row.style.background = hover));
      row.addEventListener("pointerleave", () => (row.style.background = bg));
    }

    row.appendChild(
      this._makeToggle(
        layer.visible ? PaintIcons.LAYER_VISIBLE : PaintIcons.LAYER_HIDDEN,
        layer.visible,
        active,
        layer.visible ? "Hide this layer" : "Show this layer",
        "visible",
        () => this._set(`doc.layers[${layer.id}].visible`, !layer.visible)
      )
    );
    row.appendChild(
      this._makeToggle(
        layer.locked ? PaintIcons.LAYER_LOCKED : PaintIcons.LAYER_UNLOCKED,
        !layer.locked,
        active,
        layer.locked ? "Unlock this layer" : "Lock this layer",
        "locked",
        () => this._set(`doc.layers[${layer.id}].locked`, !layer.locked)
      )
    );

    const typeIcon =
      layer instanceof RasterLayer ? PaintIcons.LAYER_RASTER : PaintIcons.LAYER_VECTOR;
    const icon = this._makeIcon(typeIcon, this.getDefault("TypeIconSize") as number, active);
    const renaming = this._renaming === layer.id;
    const name = renaming ? this._makeNameEditor(layer) : this._makeName(layer, active);
    row.append(icon, name);
    explain(
      active
        ? "The active layer, which takes what you paint and draw. Double-tap to rename it."
        : "Tap to make this layer the active one. Double-tap to rename it.",
      row,
      icon,
      name
    );
    if (layer instanceof VectorLayer && layer.shapes.length > 0) {
      row.appendChild(this._makeDisclosure(layer, active));
    }

    row.addEventListener("click", () => this._setActive(layer.id));
    // raw-listener: the whole row but its buttons takes the double-click that renames (F26)
    row.addEventListener("dblclick", () => this._setRenaming(layer.id));
    return row;
  }

  private _makeIcon(icon: number, size: number, inverted: boolean) {
    const div = document.createElement("div");
    div.style.width = div.style.minWidth = `${size}px`;
    div.style.height = `${size}px`;
    getIconManager().setCSS(icon, div, SHEET, size);
    if (inverted) {
      div.style.filter = this.getDefault("ActiveIconFilter") as string;
    }
    return div;
  }

  private _makeToggle(
    icon: number,
    common: boolean,
    inverted: boolean,
    title: string,
    name: string,
    onToggle: () => void
  ) {
    const size = this.getDefault("ToggleSize") as number;
    const div = this._makeIcon(icon, size, inverted);
    // a finger's target is wider than the glyph; the padding round it is part of the toggle
    const pad = Math.max(((this.getDefault("ToggleHit") as number) - size) / 2, 0);
    if (pad > 0) {
      div.style.padding = `${pad}px`;
      div.style.backgroundOrigin = "content-box";
      div.style.backgroundClip = "content-box";
    }
    div.title = title;
    div.setAttribute("data-toggle", name);
    div.setAttribute("role", "button");
    if (common) {
      div.style.opacity = "" + (this.getDefault("ToggleOffOpacity") as number);
    }

    div.addEventListener("click", (e) => {
      e.stopPropagation();
      onToggle();
    });
    div.addEventListener("dblclick", (e) => e.stopPropagation());
    return div;
  }

  private _makeName(layer: Layer, active: boolean) {
    const font = this.getDefault("RowFont") as CSSFont;
    const name = document.createElement("div");
    name.textContent = layer.name;
    name.setAttribute("data-name", "");
    name.style.flexGrow = "1";
    name.style.overflow = "hidden";
    name.style.textOverflow = "ellipsis";
    name.style.whiteSpace = "nowrap";
    name.style.font = font.genCSS();

    let color = this.getDefault("RowText") as string;
    if (active) {
      color = this.getDefault("RowActiveText") as string;
    } else if (!layer.visible) {
      color = this.getDefault("RowDimText") as string;
    }
    name.style.color = color;
    return name;
  }

  private _makeNameEditor(layer: Layer) {
    const font = this.getDefault("RowFont") as CSSFont;
    const input = document.createElement("input");
    input.value = layer.name;
    input.style.flexGrow = "1";
    input.style.minWidth = "0px";
    input.style.font = font.genCSS();
    input.setAttribute("aria-label", "Layer name");

    let done = false;
    // a press outside the field ends the rename, as a blur does: the canvas takes focus from no one
    const outside = (e: PointerEvent) => {
      if (!e.composedPath().includes(input)) {
        finish(true);
      }
    };
    const finish = (commit: boolean) => {
      if (done) {
        return;
      }
      done = true;
      window.removeEventListener("pointerdown", outside, true);
      this._setRenaming(undefined);

      const text = input.value.trim();
      if (commit && text && text !== layer.name) {
        this._set(`doc.layers[${layer.id}].name`, text);
      }
    };

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        finish(true);
      } else if (e.key === "Escape") {
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("click", (e) => e.stopPropagation());

    // raw-listener: ends the rename at a press the canvas keeps from moving focus (F26)
    window.addEventListener("pointerdown", outside, true);
    window.setTimeout(() => {
      input.focus();
      input.select();
    });
    return input;
  }

  private _set(path: string, value: unknown) {
    if (this.ctx) {
      this.setPathValue(this.ctx, path, value);
    }
  }

  private _setActive(id: number) {
    const ctx = this.ctx as unknown as ContextLike | undefined;
    if (!ctx || this.doc?.activeLayer === id) {
      return;
    }

    ctx.api.execTool(ctx, `layer.set_active(id=${id})`).catch((error: unknown) => {
      if (!reportIfRefused(error, ctx)) {
        console.error(error);
      }
    });
  }

  // an id list cannot be written in a toolpath string, so the op is built as an object
  private _run(op: ToolOp) {
    const ctx = this.ctx as unknown as ContextLike | undefined;
    ctx?.toolstack.execTool(ctx, op).catch((error: unknown) => {
      if (!reportIfRefused(error, ctx)) {
        console.error(error);
      }
    });
  }
}
UIBase.register(LayerList);
