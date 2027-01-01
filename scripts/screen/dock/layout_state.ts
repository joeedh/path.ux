import nstructjs from "../../path-controller/util/struct";
import { Vector2 } from "../../path-controller/util/vectormath";
import type { StructReader } from "../../util/nstructjs";

/** Edge a dock region is attached to. */
export type PanelSide = "left" | "right" | "top" | "bottom";

export const PanelSides: readonly PanelSide[] = ["left", "right", "top", "bottom"];

/** Bitmask of places a panel is allowed to go (PanelDef.allowedDocks). */
export const PanelDockMask = {
  LEFT  : 1,
  RIGHT : 2,
  TOP   : 4,
  BOTTOM: 8,
  FLOAT : 16,
  ALL   : 1 | 2 | 4 | 8 | 16,
};

export const PanelFlags = {
  /** Panel cannot be closed by the user. */
  NO_CLOSE   : 1,
  /** Panel cannot be floated (implies it stays in its allowed docks). */
  NO_FLOAT   : 2,
  /** Rollout collapse (PanelFrame closed state) is disabled. */
  NO_COLLAPSE: 4,
  /** Panel cannot be moved at all; it stays where definePanels() put it. */
  PINNED     : 8,
};

export const RegionMode = {
  /** Panels render inline in the region (rollout stacks / tab groups). */
  DOCKED: 0,
  /**
   * Only an edge-aligned tab bar is shown; clicking a tab toggles the whole
   * group's visibility.  The bar itself never hides.
   */
  RAIL  : 1,
};

/** How the panels within one stack are presented. */
export const StackMode = {
  /** Vertical rollout list (Blender N-panel style). */
  STACK: 0,
  /** One visible panel selected by a tab bar. */
  TABS : 1,
};

// Serialized state. nstructjs files these under their class names, which saved layouts hold

/** Per-panel persistent state; uidata is a saveUIData blob keyed by panel id. */
export class PanelState {
  static STRUCT = `pathux.PanelState {
  id       : string;
  closed   : bool;
  uidata   : string;
}`;

  id = "";
  /** PanelFrame rollout collapse state. */
  closed = false;
  uidata = "";

  loadSTRUCT(reader: StructReader<this>) {
    reader(this);
  }
}
nstructjs.register(PanelState);

/** One stack of panels within a region. */
export class PanelStackState {
  static STRUCT = `pathux.PanelStackState {
  mode     : int;
  panelIds : array(string);
  active   : string;
}`;

  /** StackMode. */
  mode = StackMode.STACK;
  panelIds: string[] = [];
  /** Tabs mode: id of the active tab ("" when unset). */
  active = "";

  loadSTRUCT(reader: StructReader<this>) {
    reader(this);
  }
}
nstructjs.register(PanelStackState);

export class DockRegionState {
  static STRUCT = `pathux.DockRegionState {
  side          : int;
  size          : float;
  mode          : int;
  hidden        : bool;
  railCollapsed : bool;
  stacks        : array(pathux.PanelStackState);
}`;

  /** Index into PanelSides. */
  side = 0;
  /** Width (left/right) or height (top/bottom) in CSS pixels. */
  size = 225;
  /** RegionMode. */
  mode = RegionMode.DOCKED;
  /** Hidden via hideEdge(); stacks/size are retained for restore. */
  hidden = false;
  /** Rail mode only: the docked group is currently toggled off. */
  railCollapsed = false;
  stacks: PanelStackState[] = [];

  loadSTRUCT(reader: StructReader<this>) {
    reader(this);
  }
}
nstructjs.register(DockRegionState);

export class FloatingPanelState {
  static STRUCT = `pathux.FloatingPanelState {
  panelId : string;
  pos     : vec2;
  size    : vec2;
  order   : int;
}`;

  panelId = "";
  pos = new Vector2();
  size = new Vector2();
  /** Raise order among the editor's floating panels. */
  order = 0;

  loadSTRUCT(reader: StructReader<this>) {
    reader(this);
  }
}
nstructjs.register(FloatingPanelState);

/**
 * The complete layout for one editor instance.  Editors embed this in their
 * own STRUCT (`panelLayout : pathux.PanelLayoutState`) and hand it to
 * PanelManager.loadLayout() in afterSTRUCT.
 */
export class PanelLayoutState {
  static STRUCT = `pathux.PanelLayoutState {
  regions  : array(pathux.DockRegionState);
  floating : array(pathux.FloatingPanelState);
  panels   : array(pathux.PanelState);
}`;

  regions: DockRegionState[] = [];
  floating: FloatingPanelState[] = [];
  panels: PanelState[] = [];

  loadSTRUCT(reader: StructReader<this>) {
    reader(this);
  }
}
nstructjs.register(PanelLayoutState);
