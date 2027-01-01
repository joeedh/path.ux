/**
 * Dockable / floatable editor panels.
 *
 * Design summary (see documentation/dock_panels.md):
 *
 * Each editor (Area subclass) may own a PanelManager.  The manager owns four
 * fixed edge dock regions (left/right/top/bottom) plus the editor's existing
 * content container as the untouched "center".  Panels are declared in the
 * editor's `definePanels()` hook, which registers a *catalog* of panels and
 * their default placement; a serialized PanelLayoutState overrides the
 * defaults when present and is validated against the catalog on load
 * (unknown ids dropped, missing ids inserted at their defaults).
 *
 * Regions hold ordered stacks of panels; a stack shows its panels either
 * stacked vertically (rollouts) or as tabs.  A region can also run in "rail"
 * mode: only a slim edge-aligned tab bar is shown (vertical for left/right),
 * and clicking a tab toggles visibility of the docked group — the rail itself
 * never hides.
 *
 * Floating panels live in colframe containers appended to document.body and
 * registered as screen popups, but owned by the editor: they hide with it and
 * die with it.  Because several editors of
 * the same type may be open, floating panels carry provenance affordances:
 * the owning editor's uiname (plus a disambiguator) in the title bar, a
 * hover/drag tether drawn via ScreenOverdraw, and a re-dock button.
 *
 * Serialization follows the established triad: structure through nstructjs
 * (the *State classes below), per-panel widget state through
 * saveUIData(panel, "panel:" + id) blobs keyed by panel id (not by
 * child index, so reorders don't break restore), replayed in afterSTRUCT once
 * ctx is ready.
 */

export {
  DockRegionState,
  FloatingPanelState,
  PanelDockMask,
  PanelFlags,
  PanelLayoutState,
  PanelSides,
  PanelStackState,
  PanelState,
  RegionMode,
  StackMode,
  type PanelSide,
} from "./dock/layout_state";
export { DockPanel, type IPanelHost, type PanelDef } from "./dock/dock_panel";
export type { DockRegionRuntime, PanelStackRuntime } from "./dock/region";
export { PanelManager } from "./dock/manager";
