import type { Container } from "../../core/ui";
import { UIBase, loadUIData, saveUIData } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import { buildDockFrame } from "./dock_frame";
import type { DockPanel, IPanelHost, PanelDef } from "./dock_panel";
//side-effect import: registers dock-panel-x, created directly below
import "./dock_panel";
import { FrameDrag, PanelDrag, watchTitlePress } from "./drags";
import { dropIndex, showDropZones, type DropZone } from "./drop_zones";
import { FloatTether, makeFloatFrame } from "./float_frame";
import {
  DockRegionState,
  FloatingPanelState,
  PanelFlags,
  PanelLayoutState,
  PanelSides,
  PanelStackState,
  PanelState,
  RegionMode,
  StackMode,
  type PanelSide,
} from "./layout_state";
import { RegionBuilder, makeRegion, type DockRegionRuntime } from "./region";

/**
 * Owns dock regions, floating panels, the panel catalog, and the (future)
 * drag/drop interaction.  Not a widget itself: it manages DOM inside the
 * host editor's container.
 *
 * Usage from an editor:
 *
 *   this.panels = new PanelManager(this);
 *   this.definePanels(this.panels);      // catalog + defaults via panel()
 *   this.panels.build(this.container);   // dock skeleton; content goes in
 *   this.panels.center.add(...);         // .center is the editor content
 *   this.panels.applyDefaultLayout();    // or loadLayout(saved) when loading
 */
export class PanelManager<CTX extends IContextBase = IContextBase> {
  readonly host: IPanelHost<CTX>;
  /** Catalog registered by definePanels(); keyed by panel id. */
  readonly defs = new Map<string, PanelDef<CTX>>();
  /** Live panel widgets, created lazily; keyed by panel id. */
  readonly panels = new Map<string, DockPanel<CTX>>();

  outer!: Container<CTX>;
  /** The editor's content container, framed by the four dock regions. */
  center!: Container<CTX>;

  readonly regions: Record<PanelSide, DockRegionRuntime<CTX>>;

  /** Live floating frames, keyed by panel id. */
  readonly floating = new Map<string, { frame: Container<CTX> }>();
  /** Last dock side per panel, used by re-dock / closePanel. */
  private readonly lastDock = new Map<string, PanelSide>();
  /** Panels hidden via closePanel(); layout position is retained. */
  private readonly hiddenPanels = new Set<string>();
  private readonly tether: FloatTether<CTX>;
  private readonly builder: RegionBuilder<CTX>;
  /** Deserialized per-panel state awaiting realization (uidata replay). */
  private readonly pendingState = new Map<string, PanelState>();

  constructor(host: IPanelHost<CTX>) {
    this.host = host;
    this.tether = new FloatTether(host);
    this.builder = new RegionBuilder(this, this.hiddenPanels);

    this.regions = {
      left  : makeRegion("left"),
      right : makeRegion("right"),
      top   : makeRegion("top"),
      bottom: makeRegion("bottom"),
    };
  }

  /* --- catalog / declaration (definePanels) --- */

  /** Register a panel in the catalog with its default placement. */
  panel(def: PanelDef<CTX>): this {
    if (this.defs.has(def.id)) {
      throw new Error(`duplicate panel id "${def.id}"`);
    }
    this.defs.set(def.id, def);
    return this;
  }

  /* --- skeleton --- */

  /** Build the dock frame inside `parent`; editor content goes in .center. */
  build(parent: Container<CTX>): Container<CTX> {
    const frame = buildDockFrame(parent);
    this.outer = frame.outer;
    this.center = frame.center;

    for (const side of PanelSides) {
      const r = this.regions[side];
      r.container = frame[side];
      this.builder.update(r);
    }

    return this.center;
  }

  /* --- imperative layout control --- */

  /** Move a panel into an edge region; index positions it among the
   *  region's stacks (the panel becomes its own rollout stack). */
  dockPanel(id: string, side: PanelSide, opts?: { index?: number }): void {
    this._ensurePanel(id);
    this._removeFromLayout(id);
    this.lastDock.set(id, side);

    const r = this.regions[side];
    const index = Math.min(opts?.index ?? r.stacks.length, r.stacks.length);
    r.stacks.splice(index, 0, { mode: StackMode.STACK, ids: [id] });

    this.builder.rebuild(r);
  }

  /** Dock a panel into the same stack as `targetId`, presenting the stack
   *  as tabs — the drop-a-panel-onto-a-panel gesture.  No-ops when the
   *  target isn't docked or the panel may not dock on that side. */
  dockPanelInto(id: string, targetId: string): void {
    if (id === targetId || !this.defs.has(targetId)) {
      return;
    }

    const panel = this._ensurePanel(id);
    const side = this._findSide(targetId);

    if (!side || !panel.canDock(side)) {
      return;
    }

    this._removeFromLayout(id);

    //re-find: the removal may have collapsed or dropped stacks
    const r = this.regions[this._findSide(targetId)!];
    const stack = r.stacks.find((s) => s.ids.includes(targetId))!;

    stack.mode = StackMode.TABS;
    stack.ids.splice(stack.ids.indexOf(targetId) + 1, 0, id);
    stack.active = id;

    this.lastDock.set(id, r.side);
    this.builder.rebuild(r);
  }

  /** Float a panel at rect (screen space); defaults to def.floatRect. */
  floatPanel(id: string, rect?: { pos: [number, number]; size?: [number, number] }): void {
    const panel = this._ensurePanel(id);

    if (!panel.canFloat()) {
      console.warn(`dock panel "${id}" is not allowed to float`);
      return;
    }

    const existing = this.floating.get(id);
    if (existing) {
      if (rect) {
        existing.frame.style.left = rect.pos[0] + "px";
        existing.frame.style.top = rect.pos[1] + "px";
      }
      return;
    }

    this._removeFromLayout(id);
    this.hiddenPanels.delete(id);
    panel.style.display = "";

    const def = this.defs.get(id)!;
    const pos = rect?.pos ?? def.floatRect?.pos ?? [64, 64];
    const size = rect?.size ?? def.floatRect?.size;

    const frame = makeFloatFrame(this.host, panel, pos, size, {
      dock : () => this.dockPanel(id, this.lastDock.get(id) ?? this._defaultSide(def)),
      close: () => this.closePanel(id),
      press: (frame, e) => this._startFrameDrag(frame, panel, e),
      hover: (frame, over) => (over ? this.tether.show(frame) : this.tether.hide()),
    });
    this.floating.set(id, { frame });
  }

  /** Hide a panel; its layout position and widget state are retained.
   *  A floating panel is first re-docked to its last dock side. */
  closePanel(id: string): void {
    if (this.floating.has(id)) {
      this.dockPanel(id, this.lastDock.get(id) ?? this._defaultSide(this.defs.get(id)!));
    }

    this.hiddenPanels.add(id);
    const panel = this.panels.get(id);
    if (panel) {
      panel.style.display = "none";
      const side = this._findSide(id);
      if (side) {
        this.builder.rebuild(this.regions[side]);
      }
    }
  }

  /** Re-show a panel closed with closePanel(). */
  showPanel(id: string): void {
    this.hiddenPanels.delete(id);
    const panel = this._ensurePanel(id);
    panel.style.display = "";

    //a never-docked panel goes to its default location
    if (!this._isPlaced(id)) {
      this.dockPanel(id, this._defaultSide(this.defs.get(id)!));
    } else {
      const side = this._findSide(id);
      if (side) {
        this.builder.rebuild(this.regions[side]);
      }
    }
  }

  isPanelClosed(id: string): boolean {
    return this.hiddenPanels.has(id);
  }

  /** Discard the current layout and rebuild from the catalog's defaults. */
  resetLayout(): void {
    for (const id of [...this.floating.keys()]) {
      this._unfloat(id);
    }
    for (const side of PanelSides) {
      const r = this.regions[side];
      r.stacks = [];
      r.hidden = false;
      r.railCollapsed = false;
    }
    this.hiddenPanels.clear();
    this.lastDock.clear();
    this.applyDefaultLayout();
  }

  /** Place every catalogued panel at its default dock. */
  applyDefaultLayout(): void {
    for (const def of this.defs.values()) {
      if (this._isPlaced(def.id)) {
        continue;
      }

      if (def.dock === "float") {
        this.floatPanel(def.id, def.floatRect);
        if (this.floating.has(def.id)) {
          continue;
        }
      }

      this.dockPanel(def.id, this._defaultSide(def));
    }
  }

  /* --- per-edge visibility (hotkey-bindable by editors) --- */

  hideEdge(side: PanelSide): void {
    const r = this.regions[side];
    r.hidden = true;
    this.builder.update(r);
  }

  showEdge(side: PanelSide): void {
    const r = this.regions[side];
    r.hidden = false;
    this.builder.update(r);
  }

  /** In rail mode this collapses to the bare rail instead of hiding —
   *  the rail is the affordance for getting the panels back. */
  toggleEdge(side: PanelSide): void {
    const r = this.regions[side];

    if (r.mode === RegionMode.RAIL && !r.hidden) {
      r.railCollapsed = !r.railCollapsed;
      this.builder.applyRailState(r);
      return;
    }

    if (this.isEdgeHidden(side)) {
      this.showEdge(side);
    } else {
      this.hideEdge(side);
    }
  }

  isEdgeHidden(side: PanelSide): boolean {
    return this.regions[side].hidden;
  }

  setEdgeSize(side: PanelSide, size: number): void {
    this.regions[side].size = size;
    this.builder.update(this.regions[side]);
  }

  /** Present a docked region's panels as rollout stacks or as one tab
   *  group (StackMode.STACK / StackMode.TABS).  This merges/splits the
   *  region's stacks; per-stack tab groups are made with dockPanelInto. */
  setStackMode(side: PanelSide, mode: number): void {
    const r = this.regions[side];
    const ids = r.order;

    if (ids.length === 0) {
      return;
    }

    if (mode === StackMode.TABS) {
      if (r.stacks.length === 1 && r.stacks[0].mode === StackMode.TABS) {
        return;
      }
      const active = r.stacks.find((s) => s.mode === StackMode.TABS)?.active;
      r.stacks = [{ mode: StackMode.TABS, ids, active: active ?? ids[0] }];
    } else {
      if (r.stacks.every((s) => s.mode === StackMode.STACK)) {
        return;
      }
      r.stacks = ids.map((id) => ({ mode: StackMode.STACK, ids: [id] }));
    }

    this.builder.rebuild(r);
  }

  /** Switch a region between inline-docked and rail presentation.  In rail
   *  mode a slim edge-aligned tab bar (one tab per panel, the panels' own
   *  title bars hidden) stays visible; clicking a tab expands the group
   *  with that panel active, clicking the active tab collapses it. */
  setEdgeMode(side: PanelSide, mode: number): void {
    const r = this.regions[side];

    if (r.mode === mode) {
      return;
    }

    r.mode = mode;
    this.builder.rebuild(r);
  }

  /* --- serialization --- */

  /** Snapshot the layout, including per-panel saveUIData blobs. */
  saveLayout(): PanelLayoutState {
    const state = new PanelLayoutState();

    for (const side of PanelSides) {
      const r = this.regions[side];
      const rs = new DockRegionState();

      rs.side = PanelSides.indexOf(side);
      rs.size = r.size;
      rs.mode = r.mode;
      rs.hidden = r.hidden;
      rs.railCollapsed = r.railCollapsed;

      rs.stacks = r.stacks.map((s) => {
        const stack = new PanelStackState();
        stack.mode = s.mode;
        stack.panelIds = [...s.ids];
        stack.active = s.active ?? "";
        return stack;
      });

      state.regions.push(rs);
    }

    let order = 0;
    for (const [id, fl] of this.floating) {
      const fs = new FloatingPanelState();
      const rect = fl.frame.getBoundingClientRect();

      fs.panelId = id;
      fs.pos.loadXY(rect.x, rect.y);
      fs.size.loadXY(rect.width, rect.height);
      fs.order = order++;

      state.floating.push(fs);
    }

    for (const id of this.defs.keys()) {
      const ps = new PanelState();
      ps.id = id;
      ps.closed = this.hiddenPanels.has(id);

      const panel = this.panels.get(id);
      if (panel) {
        ps.uidata = saveUIData(panel as unknown as UIBase<CTX>, "panel:" + id);
      } else {
        ps.uidata = this.pendingState.get(id)?.uidata ?? "";
      }

      state.panels.push(ps);
    }

    return state;
  }

  /**
   * Apply a deserialized layout.  Must run after definePanels() and build();
   * ids are validated against the catalog (unknown ids dropped, missing ids
   * placed at their defaults).  Call when ctx is ready (afterSTRUCT/doOnce)
   * so panel contents can build and replay their uidata.
   */
  loadLayout(state: PanelLayoutState): void {
    for (const side of PanelSides) {
      this.regions[side].stacks = [];
    }
    this.hiddenPanels.clear();
    this.pendingState.clear();

    for (const ps of state.panels) {
      if (!this.defs.has(ps.id)) {
        continue;
      }
      this.pendingState.set(ps.id, ps);
      if (ps.closed) {
        this.hiddenPanels.add(ps.id);
      }
    }

    for (const rs of state.regions) {
      const side = PanelSides[rs.side];
      if (!side) {
        continue;
      }

      const r = this.regions[side];
      r.size = rs.size;
      r.mode = rs.mode;
      r.hidden = rs.hidden;
      r.railCollapsed = rs.railCollapsed;

      for (const stack of rs.stacks) {
        const ids = stack.panelIds.filter((id) => this.defs.has(id) && !this._isPlaced(id));
        if (ids.length === 0) {
          continue;
        }

        if (stack.mode === StackMode.TABS && ids.length > 1) {
          r.stacks.push({
            mode: StackMode.TABS,
            ids,
            active: ids.includes(stack.active) ? stack.active : ids[0],
          });
        } else {
          //rollout stacks are per-panel; also splits legacy multi-id stacks
          for (const id of ids) {
            r.stacks.push({ mode: StackMode.STACK, ids: [id] });
          }
        }

        for (const id of ids) {
          this.lastDock.set(id, side);
        }
      }
    }

    for (const side of PanelSides) {
      this.builder.rebuild(this.regions[side]);
    }

    for (const fs of state.floating) {
      if (this.defs.has(fs.panelId) && !this._isPlaced(fs.panelId)) {
        const rect: { pos: [number, number]; size?: [number, number] } = {
          pos: [fs.pos[0], fs.pos[1]],
        };
        if (fs.size[0] > 0 && fs.size[1] > 0) {
          rect.size = [fs.size[0], fs.size[1]];
        }
        this.floatPanel(fs.panelId, rect);
      }
    }

    //panels the layout predates get their default placement
    this.applyDefaultLayout();
  }

  /* --- host lifecycle (called from Area) --- */

  /** Hide floating frames while the host editor is inactive in its tile. */
  _hostHidden(): void {
    for (const fl of this.floating.values()) {
      fl.frame.style.display = "none";
    }
  }

  _hostShown(): void {
    for (const fl of this.floating.values()) {
      fl.frame.style.display = "";
    }
  }

  /** Remove all floating frames from the DOM (host editor destroyed). */
  destroyFloats(): void {
    for (const id of [...this.floating.keys()]) {
      this._unfloat(id);
    }
  }

  /* --- internals --- */

  private _isPlaced(id: string): boolean {
    return this._findSide(id) !== undefined || this.floating.has(id);
  }

  /** Detach a floating frame, keeping the panel widget alive. */
  private _unfloat(id: string): void {
    const fl = this.floating.get(id);
    if (!fl) {
      return;
    }

    this.floating.delete(id);

    const panel = this.panels.get(id);
    if (panel) {
      HTMLElement.prototype.remove.call(panel);
    }

    fl.frame.remove();
  }

  /* --- cross-editor transfer --- */

  /** Move a panel to another editor's manager (same panel catalog — peers
   *  are editors of the same type).  Widget state travels via saveUIData;
   *  in this editor the panel becomes closed ("moved away"), so showPanel
   *  brings it back locally. */
  transferPanel(
    id: string,
    target: PanelManager<CTX>,
    side: PanelSide,
    opts?: { index?: number }
  ): void {
    if (target === this || !target.defs.has(id)) {
      return;
    }

    const srcPanel = this.panels.get(id);
    const uidata = srcPanel
      ? saveUIData(srcPanel as unknown as UIBase<CTX>, "panel:" + id)
      : this.pendingState.get(id)?.uidata;

    this._removeFromLayout(id);
    this.hiddenPanels.add(id);
    if (srcPanel) {
      srcPanel.style.display = "none";
    }

    target.hiddenPanels.delete(id);
    target.dockPanel(id, side, opts);

    if (uidata) {
      loadUIData(target.panels.get(id)! as unknown as UIBase<CTX>, uidata);
    }
  }

  /* --- drag interaction --- */

  /** Dock, tab-into, or transfer depending on the drop zone hit. */
  private _dropOnZone(id: string, zone: DropZone<CTX>, x: number, y: number): void {
    if (zone.kind === "stack" && zone.targetId !== undefined) {
      if (zone.pm === this) {
        this.dockPanelInto(id, zone.targetId);
      } else {
        this.transferPanel(id, zone.pm, zone.side);
        zone.pm.dockPanelInto(id, zone.targetId);
      }
      return;
    }

    const index = dropIndex(zone.pm.regions[zone.side], zone.pm.panels, x, y);

    if (zone.pm === this) {
      this.dockPanel(id, zone.side, { index });
    } else {
      this.transferPanel(id, zone.pm, zone.side, { index });
    }
  }

  /** Header drag on a docked panel: ghost + drop zones; drop on a zone
   *  docks, elsewhere floats (when allowed), Escape cancels. */
  _beginPanelDrag(panel: DockPanel<CTX>, e: PointerEvent): void {
    const id = panel.panelId;
    const drag = new PanelDrag(panel.def.title, showDropZones(this, panel), (zone, x, y) => {
      if (zone) {
        this._dropOnZone(id, zone, x, y);
      } else if (panel.canFloat()) {
        this.floatPanel(id, { pos: [x - 24, y - 12] });
      }
    });

    drag.place(e.x, e.y);
    drag.startFrom(panel, this.host.ctx);
  }

  /** Move a floating frame with the pointer; dropping on a dock zone
   *  re-docks the panel. */
  private _startFrameDrag(frame: Container<CTX>, panel: DockPanel<CTX>, e: PointerEvent): void {
    if (!this.host.panelLayoutEditable) {
      return;
    }

    const drag = new FrameDrag(frame, showDropZones(this, panel), e.x, e.y, {
      // keeps the ownership link visible
      moved: () => this.tether.show(frame),
      ended: () => this.tether.hide(),
      drop : (zone, x, y) => this._dropOnZone(panel.panelId, zone, x, y),
    });
    drag.startFrom(frame, this.host.ctx);
  }

  _canDrag(panel: DockPanel<CTX>): boolean {
    return this.host.panelLayoutEditable && !((panel.def.flags ?? 0) & PanelFlags.PINNED);
  }

  private _defaultSide(def: PanelDef<CTX>): PanelSide {
    const dock = def.dock ?? "right";
    //"float" panels are placed by applyDefaultLayout; "right" is the fallback dock side
    return dock === "float" ? "right" : dock;
  }

  private _findSide(id: string): PanelSide | undefined {
    return PanelSides.find((side) => this.regions[side].stacks.some((s) => s.ids.includes(id)));
  }

  private _removeFromLayout(id: string) {
    this._unfloat(id);

    for (const side of PanelSides) {
      const r = this.regions[side];
      let changed = false;

      for (let i = r.stacks.length - 1; i >= 0; i--) {
        const s = r.stacks[i];
        const j = s.ids.indexOf(id);
        if (j < 0) {
          continue;
        }

        s.ids.splice(j, 1);
        changed = true;

        if (s.ids.length === 0) {
          r.stacks.splice(i, 1);
        } else if (s.ids.length === 1) {
          //a tab group of one degrades to a plain rollout
          s.mode = StackMode.STACK;
        }
        if (s.active === id) {
          s.active = s.ids[0];
        }
      }

      if (changed) {
        this.builder.rebuild(r);
      }
    }
  }

  /** Rollout collapse changed on a docked panel: re-fit the panel and its
   *  region so a collapsed panel gives up its footprint. */
  _onPanelCollapse(panel: DockPanel<CTX>): void {
    const side = this._findSide(panel.panelId);
    if (!side) {
      return;
    }

    const r = this.regions[side];
    this.builder.applyCollapseShrink(r, panel);
    this.builder.update(r);
  }

  _ensurePanel(id: string): DockPanel<CTX> {
    const existing = this.panels.get(id);
    if (existing) {
      return existing;
    }

    const def = this.defs.get(id);
    if (!def) {
      throw new Error(`unknown panel id "${id}" (missing panel() declaration)`);
    }

    const panel = UIBase.createElement("dock-panel-x") as DockPanel<CTX>;
    panel.panelId = id;
    panel.def = def;
    panel.manager = this;
    panel.ctx = this.host.ctx;
    panel.contents.ctx = this.host.ctx;
    panel.setAttribute("label", def.title);
    panel._applyCollapseFlag();

    this.panels.set(id, panel);

    //build into the panel's contents (as container.panel() returns), so the
    //widgets live inside the collapsible PanelContents; building on the panel
    //itself routes through forwardContainerMethods, which lands them in the
    //panel's shadow beside contents where rollout-collapse can't hide them.
    def.build(panel.contents as unknown as Container<CTX>, panel);

    //content size constraints; oversize content scrolls inside the panel
    const [minW, minH] = def.minSize ?? [];
    const [maxW, maxH] = def.maxSize ?? [];
    const cs = panel.contents.style;

    if (minW !== undefined) {
      cs.minWidth = minW + "px";
    }
    if (minH !== undefined) {
      cs.minHeight = minH + "px";
    }
    if (maxW !== undefined) {
      cs.maxWidth = maxW + "px";
    }
    if (maxH !== undefined) {
      cs.maxHeight = maxH + "px";
    }
    if (maxW !== undefined || maxH !== undefined) {
      cs.overflow = "auto";
    }

    panel.titleframe.addEventListener("pointerdown", (e: PointerEvent) => {
      // the frame's header does the dragging while the panel floats
      if (this._canDrag(panel) && !this.floating.has(id)) {
        watchTitlePress(panel.titleframe, e, (e2) => this._beginPanelDrag(panel, e2));
      }
    });

    const pending = this.pendingState.get(id);
    if (pending) {
      if (pending.uidata) {
        loadUIData(panel as unknown as UIBase<CTX>, pending.uidata);
      }
      this.pendingState.delete(id);
    }

    return panel;
  }
}
