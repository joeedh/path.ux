import {
  HotKey,
  KeyMap,
  type AnyToolHandler,
  type Container,
  type ContextLike,
  type ToolOp,
} from "path.ux";

import type { GesturePress, GestureTable } from "../core/gestures";

import type { StrokeHost } from "../ops/stroke";
import type { ShapeGestureHost } from "../ops/shape_gestures";
import type { ViewTransform } from "../render/view_render";

/**
 * What lies under a point of a canvas, as the canvas editor's `pick` finds it: a corner of the
 * active shape, a shape, the canvas, or nothing. `x` and `y` are in document pixels.
 */
export type PickTarget =
  | { kind: "none" }
  | { kind: "canvas"; x: number; y: number }
  | { kind: "shape"; x: number; y: number; id: number; layer: number }
  | {
      kind: "corner";
      x: number;
      y: number;
      /** The shape whose corner it is, and the corner, a value of `ShapeCorners`. */
      id: number;
      corner: number;
      /** The shape under the corner, which a click picks, or -1 for none. */
      under: number;
    };

/** The run a press began and the facts the canvas computed for it, before a mode picks a row. */
export type PressStart = Pick<GesturePress, "run" | "facts" | "cause">;

/** An op a press starts, which takes the press's row once it has passed its checks. */
export type GestureOp = ToolOp & { press: GesturePress | undefined };

/** A handler a press starts with its op, which takes the press's row as a `GestureOp` does. */
export type GestureHandler = AnyToolHandler & { press: GesturePress | undefined };

/** What a mode may use of the canvas editor it acts in. */
export interface ModeEditor extends StrokeHost, ShapeGestureHost {
  readonly ctx: unknown;
  /** CSS pixels of view for each document pixel. */
  readonly zoom: number;
  readonly viewTransform: ViewTransform;
  /** The pointer's position in the view, in CSS pixels, while it is over the view. */
  readonly hoverView: [number, number] | undefined;
  /** Runs a tool, showing the reason in the status line if it is refused. */
  runTool(op: ToolOp, e?: PointerEvent): void;
  /** Runs the op a press started, and reports the press's row or its refused row. */
  runGesture(op: GestureOp, e: PointerEvent, press: GesturePress): void;
  runGesture(op: ToolOp, e: PointerEvent, press: GesturePress, handler: GestureHandler): void;
  /** Reads a theme value of the canvas's style class. */
  getDefault(key: string): unknown;
}

/** A mode's name, its label and its icon. */
export interface ToolModeDef {
  name: string;
  uiname: string;
  icon: number;
  /** What a finger does on the canvas in this mode, for the help picker of the touch shell. */
  help: string;
}

/**
 * A tool mode decides what a press on the canvas starts, and adds its own hotkeys, overlay
 * and controls. There is one instance of each mode for the app, so a mode keeps no state
 * about one editor.
 */
export abstract class ToolMode {
  /** The mode's hotkeys, live only while it is the active mode. */
  readonly keymap: KeyMap;
  /**
   * The mode's tool keys, which work over every area while it is the active mode. The screen
   * keymap holds them (screen_keys.ts), and `keymap` does not.
   */
  readonly toolKeys: readonly HotKey[];

  constructor() {
    this.keymap = new KeyMap([], "toolmode." + this.def().name);
    this.buildKeymap(this.keymap);
    this.toolKeys = this.buildToolKeys();
  }

  abstract def(): ToolModeDef;

  /** The mode's machine on a canvas, whose press rows `onPointerDown` chooses between. */
  abstract readonly gestures: GestureTable;

  /** Adds the mode's hotkeys. */
  buildKeymap(_keymap: KeyMap) {}

  /** The mode's tool keys. */
  buildToolKeys(): HotKey[] {
    return [];
  }

  /**
   * Starts a modal op for a press, if the mode has one, and hands it the row it takes. Returns
   * true when it handled the press.
   */
  abstract onPointerDown(
    e: PointerEvent,
    editor: ModeEditor,
    target: PickTarget,
    press: PressStart
  ): boolean;

  /** Called when the pointer moves over a canvas without a button held. */
  onHover(_editor: ModeEditor, _target: PickTarget) {}

  /** The CSS cursor over `target`. */
  cursor(_editor: ModeEditor, _target: PickTarget) {
    return "default";
  }

  /** Draws over the document, in view (CSS pixel) coordinates. */
  drawOverlay(_g: CanvasRenderingContext2D, _editor: ModeEditor) {}

  /** Adds the mode's controls to the canvas header. */
  buildHeader(_row: Container<ContextLike>) {}

  /** Adds the mode's controls to the Tool tab of the Properties editor. */
  buildProperties(_container: Container<ContextLike>) {}

  /** Called on each update of a Tool tab this mode built, to follow a change such as a new active item. */
  updateProperties(_container: Container<ContextLike>) {}

  /** Adds what the next press on the canvas will use to the phone's context row. */
  buildContextRow(_row: Container<ContextLike>) {}

  /** Called on each update of a context row this mode built, as `updateProperties` is. */
  updateContextRow(_row: Container<ContextLike>) {}
}

const modes = new Map<number, ToolMode>();

/** Registers the one instance of a mode under its value in `ToolModes`. */
export function registerToolMode(value: number, mode: ToolMode) {
  modes.set(value, mode);
}

/** Every registered mode. */
export function toolModes(): ToolMode[] {
  return [...modes.values()];
}

/** The mode registered for a value of `ToolModes`, if any. */
export function getToolMode(value: number): ToolMode | undefined {
  return modes.get(value);
}

/**
 * Lets a slider in the phone's context row shrink beside the others, with the compact trigger so
 * that its name still reads in full.
 */
export function narrowInRow(slider: HTMLElement) {
  slider.setAttribute("trigger-look", "compact");
  Object.assign(slider.style, { flexShrink: "1", minWidth: "0" });
}

/**
 * Adds a bare colour swatch bound to `path` to the phone's context row. `prop()` would set the
 * button beside a label; the row's host supplies the swatch's size as overrides.
 */
export function contextSwatch(row: Container<ContextLike>, path: string) {
  const swatch = row.colorbutton(path);
  swatch.overrideDefault("width", row.getDefault("ContextSwatchWidth"));
  swatch.overrideDefault("height", row.getDefault("ContextSwatchHeight"));
  swatch.noLabel = true;
  swatch.style.flex = "0 0 auto";
  swatch.setCSS();
  return swatch;
}
