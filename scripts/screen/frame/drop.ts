import type { Screen } from "../FrameManager";
import { Area, type ScreenAreaAny } from "../ScreenArea";
import { spansScreen } from "./layout_ops";
import { destroyDetachedEditor } from "./lifecycle";

type AnyScreen = Screen<any, any>;

/** One of the boxes the area drag tool draws on a tile, and what a drop on it asks for. */
export interface DropBox {
  /** The tile the box is on. */
  sarea: ScreenAreaAny;
  /** Whether a split puts the halves above each other, or -1 to take the whole tile. */
  horiz: boolean | number;
  /** Where a split divides the tile, from 0 to 1. */
  t: number;
  /** The half of a split that the dragged tile takes: `"l"`, `"r"`, `"t"` or `"b"`. */
  side: string | number;
}

/**
 * What a drop does to the layout. With `copy`, the dragged tile stays and a copy of it lands,
 * since taking the tile out would leave a hole.
 */
export type Drop =
  /** Nothing: the tile was dropped on itself. */
  | { kind: "none" }
  /** The tile takes the place of the one under it. */
  | { kind: "replace"; copy: boolean }
  /** The tile grows over its neighbor, which goes. */
  | { kind: "expand" }
  /** A floating tile hands its editors to the tile under it, and goes. */
  | { kind: "merge" }
  /** The tile under it is split, and the tile takes one half. */
  | { kind: "split"; copy: boolean };

/** Decides what dropping `src` on `box` does. Changes nothing. */
export function planDrop(screen: AnyScreen, src: ScreenAreaAny, box: DropBox): Drop {
  const dst = box.sarea;
  const wholeTile = box.horiz === -1;
  if (wholeTile && dst === src) {
    return { kind: "none" };
  }

  const neighbors = screen.areasBorder(src, dst);
  const leavesNoHole = dst !== src && (Boolean(src.floating) || spansScreen(screen, src));
  if (!wholeTile) {
    return { kind: "split", copy: !leavesNoHole || neighbors };
  }
  if (src.floating) {
    return { kind: "merge" };
  }
  return neighbors ? { kind: "expand" } : { kind: "replace", copy: !leavesNoHole };
}

/** Does to the layout what `planDrop` decided. The tile that lands takes the keys. */
export function applyDrop(screen: AnyScreen, src: ScreenAreaAny, box: DropBox, drop: Drop) {
  const dst = box.sarea;

  switch (drop.kind) {
    case "none":
      return;

    case "expand":
      for (const axis of [0, 1] as const) {
        const end = Math.max(src.pos[axis] + src.size[axis], dst.pos[axis] + dst.size[axis]);
        src.pos[axis] = Math.min(src.pos[axis], dst.pos[axis]);
        src.size[axis] = end - src.pos[axis];
      }
      screen.removeArea(dst);
      screen.setActiveArea(src);
      break;

    case "merge":
      // off the screen first, with its editors alive
      screen.removeArea(src, false);
      moveEditors(src, dst);
      src.remove();
      screen.setActiveArea(dst);
      break;

    case "replace":
      land(screen, src, dst, drop.copy);
      break;

    case "split": {
      if (!drop.copy) {
        screen.removeArea(src, false);
      }
      const half = screen.splitArea(dst, box.t, Boolean(box.horiz));
      const first = box.side === "l" || box.side === "t";
      land(screen, src, first ? dst : half, drop.copy);
      break;
    }
  }

  screen._internalRegenAll();
}

/** Puts `src`, or a copy of it, in the place of `dst`. */
function land(screen: AnyScreen, src: ScreenAreaAny, dst: ScreenAreaAny, copy: boolean) {
  if (!copy && screen.sareas.includes(src)) {
    // the tile is put back at once, so its background tabs have to live
    screen.removeArea(src, false);
  }
  const landed = copy ? src.copy(screen) : src;
  screen.replaceArea(dst, landed);
  screen.setActiveArea(landed);
}

/**
 * Moves the editors of `src` into `dst` and shows the one `src` showed. An editor of `dst` stays as
 * a tab, unless `src` brings one of the same kind: that one is destroyed.
 */
function moveEditors(src: ScreenAreaAny, dst: ScreenAreaAny) {
  const shown = dst.area;
  if (shown) {
    if (dst.switcher) {
      // the tile's own tab bar, which sits in the editor's header
      HTMLElement.prototype.remove.call(dst.switcher);
    }
    shown.push_ctx_active();
    shown.on_area_inactive();
    shown.remove();
    shown.pop_ctx_active();
  }

  for (const editor of [...dst.editors]) {
    const name = Area.getAreaName(editor);
    if (!(name in src.editormap)) continue;

    dst.editors.remove(editor);
    delete dst.editormap[name];
    editor.dead = true;
    destroyDetachedEditor(editor);
  }

  for (const editor of src.editors) {
    dst.editors.push(editor);
    dst.editormap[Area.getAreaName(editor)] = editor;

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
}
