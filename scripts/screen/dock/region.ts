import type { Container } from "../../core/ui";
import { UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
//side-effect import: registers tabbar-x/tabcontainer-x, created directly below
import "../../widgets/ui_tabs";
import type { TabBar, TabContainer } from "../../widgets/ui_tabs";
import type { DockPanel } from "./dock_panel";
import { GripDrag, watchTabPress } from "./drags";
import { RegionMode, StackMode, type PanelSide } from "./layout_state";
import type { PanelManager } from "./manager";

/** Runtime (non-serialized) state of one stack of panels within a region. */
export interface PanelStackRuntime<CTX extends IContextBase = IContextBase> {
  /** StackMode.  STACK stacks hold exactly one panel (a rollout);
   *  TABS stacks hold one or more panels behind a tab bar. */
  mode: number;
  ids: string[];
  /** Tabs mode: id of the active tab. */
  active?: string;
  /** Tabs mode: the TabContainer presenting the stack (transient). */
  tabs?: TabContainer<CTX>;
}

/** Runtime (non-serialized) state of one dock region. */
export interface DockRegionRuntime<CTX extends IContextBase = IContextBase> {
  side: PanelSide;
  container?: Container<CTX>;
  /** Width (left/right) or height (top/bottom) in CSS pixels. */
  size: number;
  /** RegionMode. */
  mode: number;
  hidden: boolean;
  railCollapsed: boolean;
  /** Panel stacks in display order.  Panels dock as their own STACK-mode
   *  stack; dropping one panel onto another merges them into a TABS stack. */
  stacks: PanelStackRuntime<CTX>[];
  /** All panel ids in the region, in display order (derived from stacks). */
  readonly order: string[];
  /** Rail mode: the edge-aligned tab bar (never hidden). */
  rail?: TabBar<CTX>;
  /** Rail mode: container holding the panels next to the rail. */
  stackWrap?: Container<CTX>;
  /** Rail mode: id of the panel shown when the group is expanded. */
  activeRail?: string;
  /** Resize grip on the region's center-facing edge. */
  grip?: HTMLDivElement;
}

export function makeRegion<CTX extends IContextBase>(side: PanelSide): DockRegionRuntime<CTX> {
  return {
    side,
    size         : 225,
    mode         : RegionMode.DOCKED,
    hidden       : false,
    railCollapsed: false,
    stacks       : [],
    get order(): string[] {
      return this.stacks.flatMap((s) => s.ids);
    },
  };
}

/** Builds and refreshes the DOM of a manager's dock regions from their state. */
export class RegionBuilder<CTX extends IContextBase = IContextBase> {
  /** `hidden` is the manager's live set of closed panels. */
  constructor(
    private readonly pm: PanelManager<CTX>,
    private readonly hidden: ReadonlySet<string>
  ) {}

  /** In a horizontal region a collapsed rollout shrinks to its header so
   *  siblings take the space; expanded panels stretch as before. */
  applyCollapseShrink(r: DockRegionRuntime<CTX>, panel: DockPanel<CTX>) {
    const horiz = r.side === "top" || r.side === "bottom";
    const shrink = horiz && panel.closed && r.mode === RegionMode.DOCKED;

    panel.style.width = shrink ? "fit-content" : "100%";
    panel.style.alignSelf = shrink ? "flex-start" : "";
    panel.style.flexGrow = shrink ? "0" : "";
  }

  /** True when every visible panel in a docked region is a collapsed
   *  rollout — the region then shrinks to its headers instead of r.size. */
  private allPanelsCollapsed(r: DockRegionRuntime<CTX>): boolean {
    if (r.mode !== RegionMode.DOCKED) {
      return false;
    }

    let seen = false;
    for (const stack of r.stacks) {
      for (const id of stack.ids) {
        if (this.hidden.has(id)) {
          continue;
        }
        if (stack.mode === StackMode.TABS) {
          return false; //tab groups have no rollout collapse
        }
        const panel = this.pm.panels.get(id);
        if (!panel?.closed) {
          return false;
        }
        seen = true;
      }
    }

    return seen;
  }

  update(r: DockRegionRuntime<CTX>) {
    const c = r.container;
    if (!c) {
      return;
    }

    const visible = !r.hidden && r.order.length > 0;
    if (visible) {
      c.removeAttribute("data-dock-hidden");
    } else {
      c.setAttribute("data-dock-hidden", "1");
    }

    //a collapsed rail shrinks to the bare tab bar; a docked region whose
    //panels are all collapsed rollouts shrinks to their headers
    const collapsed = (r.mode === RegionMode.RAIL && r.railCollapsed) || this.allPanelsCollapsed(r);

    if (r.side === "left" || r.side === "right") {
      c.style.setProperty("width", collapsed ? "auto" : r.size + "px", "important");
      c.style.removeProperty("height");
    } else {
      c.style.setProperty("height", collapsed ? "auto" : r.size + "px", "important");
      c.style.setProperty("width", "100%", "important");
    }
  }

  /** Rebuild a region's DOM from its stacks/mode; panels survive detached. */
  rebuild(r: DockRegionRuntime<CTX>) {
    const c = r.container;
    if (!c) {
      return;
    }

    for (const [, panel] of this.pm.panels) {
      if (c.shadow.contains(panel)) {
        HTMLElement.prototype.remove.call(panel);
        panel._setTitleHidden(false);
      }
    }

    r.grip?.remove();
    r.grip = undefined;

    c.clear();
    r.rail = undefined;
    r.stackWrap = undefined;
    for (const stack of r.stacks) {
      stack.tabs = undefined;
    }

    if (r.mode === RegionMode.RAIL && r.order.length > 0) {
      this.buildRail(r);
    } else {
      for (const stack of r.stacks) {
        if (stack.mode === StackMode.TABS) {
          this.buildTabStack(r, stack);
          continue;
        }

        for (const id of stack.ids) {
          const panel = this.pm._ensurePanel(id);
          c.add(panel as unknown as Container<CTX>);
          panel._setTitleHidden(false);
          panel.style.display = this.hidden.has(id) ? "none" : "";
          this.applyCollapseShrink(r, panel);
        }
      }
    }

    this.addGrip(r);
    this.update(r);
  }

  /** Tabs presentation for one stack: one visible panel selected by a tab
   *  bar; panel title bars hide (the tabs are the headers).  Dragging a
   *  tab out of the bar detaches its panel into the drag-to-dock gesture. */
  private buildTabStack(r: DockRegionRuntime<CTX>, stack: PanelStackRuntime<CTX>) {
    const c = r.container!;

    const visible = stack.ids.filter((id) => !this.hidden.has(id));
    if (visible.length === 0) {
      return;
    }

    const tc = UIBase.createElement("tabcontainer-x") as TabContainer<CTX>;
    tc.ctx = this.pm.host.ctx;
    tc.setAttribute("bar_pos", "top");
    stack.tabs = tc;

    c._add(tc as unknown as UIBase<CTX>);
    tc.checkInit();

    if (r.side === "left" || r.side === "right") {
      tc.style.setProperty("width", "100%", "important");
    } else {
      tc.style.setProperty("min-width", "0", "important");
      tc.style.setProperty("align-self", "stretch", "important");
    }
    tc.style.setProperty("flex-grow", "1", "important");
    tc.style.setProperty("min-height", "0", "important");

    for (const id of visible) {
      const panel = this.pm._ensurePanel(id);
      const tab = tc.tab(this.pm.defs.get(id)!.title, id);

      tab.add(panel as unknown as Container<CTX>);
      panel._setTitleHidden(true);
      panel.closed = false; //rollout collapse is meaningless without a header
      panel.style.display = "";
      this.applyCollapseShrink(r, panel);

      //dragging a tab out of the bar detaches its panel
      tab.ontabdragstart = (e: PointerEvent) => {
        e.preventDefault(); //suppress the tab bar's own reorder-drag
        if (this.pm._canDrag(panel)) {
          watchTabPress(e, (e2) => this.pm._beginPanelDrag(panel, e2));
        }
      };
    }

    if (stack.active === undefined || !visible.includes(stack.active)) {
      stack.active = visible[0];
    }
    tc.setActive(stack.active);

    //record tab switches so saves and rebuilds keep the active tab
    tc.onselect = (e: { tab?: { id?: unknown } }) => {
      const tabId = e?.tab?.id;
      if (tabId !== undefined && stack.ids.includes(String(tabId))) {
        stack.active = String(tabId);
      }
    };
  }

  /** Resize grip on the region's center-facing edge. */
  private addGrip(r: DockRegionRuntime<CTX>) {
    const c = r.container;

    if (!c || !this.pm.host.panelLayoutEditable || r.order.length === 0) {
      return;
    }

    c.style.setProperty("position", "relative", "important");

    const grip = document.createElement("div");
    const vert = r.side === "left" || r.side === "right";
    const anchor =
      r.side === "left"
        ? "right:0;"
        : r.side === "right"
          ? "left:0;"
          : r.side === "top"
            ? "bottom:0;"
            : "top:0;";

    grip.style.cssText =
      "position:absolute;z-index:10;background:transparent;" +
      (vert
        ? "top:0;bottom:0;width:6px;cursor:ew-resize;"
        : "left:0;right:0;height:6px;cursor:ns-resize;") +
      anchor;

    grip.addEventListener("pointerenter", () => {
      grip.style.background = "rgba(90,140,230,0.5)";
    });
    grip.addEventListener("pointerleave", () => {
      grip.style.background = "transparent";
    });
    grip.addEventListener("pointerdown", (e: PointerEvent) => {
      this.startGripDrag(r, e);
      e.preventDefault();
      e.stopPropagation();
    });

    c.shadow.appendChild(grip);
    r.grip = grip;
  }

  private startGripDrag(r: DockRegionRuntime<CTX>, e: PointerEvent) {
    //a collapsed rail (or all-collapsed region) sizes to content;
    //nothing to resize
    if ((r.mode === RegionMode.RAIL && r.railCollapsed) || this.allPanelsCollapsed(r)) {
      return;
    }

    const drag = new GripDrag<CTX>(r.side, r.size, e.x, e.y, (size) => {
      r.size = size;
      this.update(r);
    });
    drag.startFrom(r.grip!, this.pm.host.ctx);
  }

  /** Build the rail presentation: an edge-aligned tab bar plus a wrap
   *  holding the panels (title bars hidden — the tabs are the headers). */
  private buildRail(r: DockRegionRuntime<CTX>) {
    const c = r.container!;
    const horizRegion = r.side === "top" || r.side === "bottom";

    const inner = horizRegion ? c.col() : c.row();
    inner.noMarginsOrPadding();
    inner.style.setProperty("align-items", "stretch", "important");
    inner.style.setProperty("justify-content", "flex-start", "important");
    inner.style.setProperty("width", "100%", "important");
    inner.style.setProperty("height", "100%", "important");
    inner.style.setProperty("flex-grow", "1", "important");

    const wrap = inner.col();
    wrap.noMarginsOrPadding();
    wrap.style.setProperty("flex-grow", "1", "important");
    wrap.style.setProperty("overflow", "auto", "important");
    wrap.style.setProperty("min-width", "0", "important");
    r.stackWrap = wrap;

    const rail = UIBase.createElement("tabbar-x") as TabBar<CTX>;
    rail.ctx = this.pm.host.ctx;
    rail.setAttribute("bar_pos", r.side);
    r.rail = rail;

    //the rail sits flush against the editor's edge
    if (r.side === "left" || r.side === "top") {
      inner._prepend(rail as unknown as UIBase<CTX>);
    } else {
      inner._add(rail as unknown as UIBase<CTX>);
    }

    const visibleIds = r.order.filter((id) => !this.hidden.has(id));

    if (!r.activeRail || !visibleIds.includes(r.activeRail)) {
      r.activeRail = visibleIds[0];
    }

    let railIgnore = false;

    for (const id of visibleIds) {
      rail.addTab(this.pm.defs.get(id)!.title, id);
    }

    rail.onselect = (e) => {
      if (railIgnore) {
        return;
      }
      const tab = e.tab ?? rail.tabs.active;
      if (tab) {
        this.onRailTabClick(r, String(tab.id));
      }
    };

    //reflect the active panel without re-firing onselect
    const active = rail.tabs.find((t) => String(t.id) === r.activeRail);
    if (active) {
      railIgnore = true;
      rail.setActive(active);
      railIgnore = false;
    }

    for (const id of r.order) {
      const panel = this.pm._ensurePanel(id);
      wrap.add(panel as unknown as Container<CTX>);
      panel._setTitleHidden(true);
      panel.closed = false; //rollout collapse is meaningless without a header
      this.applyCollapseShrink(r, panel);
    }

    this.applyRailState(r);
  }

  /** Sync panel/wrap visibility with railCollapsed + activeRail. */
  applyRailState(r: DockRegionRuntime<CTX>) {
    if (r.mode !== RegionMode.RAIL || !r.stackWrap) {
      this.update(r);
      return;
    }

    r.stackWrap.style.setProperty("display", r.railCollapsed ? "none" : "flex", "important");

    for (const id of r.order) {
      const panel = this.pm.panels.get(id);
      if (!panel) {
        continue;
      }
      const shown = !r.railCollapsed && id === r.activeRail && !this.hidden.has(id);
      panel.style.display = shown ? "" : "none";
    }

    if (r.rail && r.activeRail) {
      const active = r.rail.tabs.find((t) => String(t.id) === r.activeRail);
      if (active && r.rail.tabs.active !== active) {
        r.rail.setActive(active);
      }
    }

    this.update(r);
  }

  /** Rail tab click: expand-with-panel / switch / collapse-on-active. */
  private onRailTabClick(r: DockRegionRuntime<CTX>, id: string) {
    if (r.railCollapsed) {
      r.railCollapsed = false;
      r.activeRail = id;
    } else if (r.activeRail === id) {
      r.railCollapsed = true;
    } else {
      r.activeRail = id;
    }

    this.applyRailState(r);
  }
}
