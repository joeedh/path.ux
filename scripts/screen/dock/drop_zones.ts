import type { IContextBase } from "../../core/context_base";
import type { DockPanel } from "./dock_panel";
import { PanelSides, RegionMode, StackMode, type PanelSide } from "./layout_state";
import type { PanelManager } from "./manager";
import type { DockRegionRuntime } from "./region";

/**
 * A place on the screen where a dragged panel can be dropped, and the element that shows it: an edge
 * region ("edge"), or a docked panel or tab group to merge into as tabs ("stack").
 */
export interface DropZone<CTX extends IContextBase = IContextBase> {
  kind: "edge" | "stack";
  side: PanelSide;
  pm: PanelManager<CTX>;
  /** Stack zones: a panel id inside the stack to merge with. */
  targetId?: string;
  el: HTMLDivElement;
  baseBg: string;
  hitBg: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The drop zones shown during one drag. */
export class DropZones<CTX extends IContextBase = IContextBase> {
  constructor(private readonly zones: readonly DropZone<CTX>[]) {}

  at(x: number, y: number): DropZone<CTX> | undefined {
    return this.zones.find((z) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h);
  }

  /** Lights the zone at a point and puts out the others. */
  highlight(x: number, y: number): void {
    const hit = this.at(x, y);
    for (const z of this.zones) {
      z.el.style.background = z === hit ? z.hitBg : z.baseBg;
    }
  }

  /** Takes the zones off the screen. `at` goes on answering, for the drop that follows. */
  remove(): void {
    for (const z of this.zones) {
      z.el.remove();
    }
  }
}

/**
 * Shows the drop zones for a panel dragged out of `home`: over the edges of its editor, over the
 * docked panels and tab groups there, and the same for each peer the panel can transfer to.
 */
export function showDropZones<CTX extends IContextBase>(
  home: PanelManager<CTX>,
  panel: DockPanel<CTX>
): DropZones<CTX> {
  const zones: DropZone<CTX>[] = [];

  const targets: PanelManager<CTX>[] = [home];
  for (const peer of home.host.getPanelPeers?.() ?? []) {
    if (peer.host.panelLayoutEditable && peer.defs.has(panel.panelId)) {
      targets.push(peer);
    }
  }

  const mk = (
    kind: "edge" | "stack",
    pm: PanelManager<CTX>,
    side: PanelSide,
    x: number,
    y: number,
    w: number,
    h: number,
    targetId?: string
  ) => {
    //edge zones blue, tab-into zones green
    const rgb = kind === "edge" ? "90,140,230" : "80,200,120";
    const baseBg = `rgba(${rgb},0.25)`;

    const el = document.createElement("div");
    el.style.cssText =
      `position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;` +
      `background:${baseBg};border:2px solid rgba(${rgb},0.7);` +
      `border-radius:4px;z-index:${kind === "edge" ? 299 : 300};pointer-events:none;`;
    document.body.appendChild(el);

    zones.push({ kind, side, pm, targetId, el, baseBg, hitBg: `rgba(${rgb},0.5)`, x, y, w, h });
  };

  for (const pm of targets) {
    const er = pm.host.getBoundingClientRect();
    const zw = Math.min(Math.max(er.width * 0.18, 48), 160);
    const zh = Math.min(Math.max(er.height * 0.18, 40), 120);

    const edge = (side: PanelSide, x: number, y: number, w: number, h: number) => {
      if (panel.canDock(side)) {
        mk("edge", pm, side, x, y, w, h);
      }
    };

    edge("left", er.x, er.y, zw, er.height);
    edge("right", er.x + er.width - zw, er.y, zw, er.height);
    edge("top", er.x, er.y, er.width, zh);
    edge("bottom", er.x, er.y + er.height - zh, er.width, zh);

    //tab-into zones: one per visible docked panel / tab group
    for (const side of PanelSides) {
      const r = pm.regions[side];
      if (r.hidden || r.mode === RegionMode.RAIL || !panel.canDock(side)) {
        continue;
      }

      for (const stack of r.stacks) {
        let el0: Element | undefined;
        let targetId: string | undefined;

        if (stack.mode === StackMode.TABS) {
          if (stack.ids.includes(panel.panelId)) {
            continue; //already in this group
          }
          el0 = stack.tabs;
          targetId = stack.active ?? stack.ids[0];
        } else {
          targetId = stack.ids[0];
          if (targetId === panel.panelId) {
            continue;
          }
          const p = pm.panels.get(targetId);
          if (!p || p.style.display === "none") {
            continue;
          }
          el0 = p;
        }

        if (!el0 || targetId === undefined) {
          continue;
        }

        const rect = el0.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          continue;
        }

        mk("stack", pm, side, rect.x, rect.y, rect.width, rect.height, targetId);
      }
    }
  }

  //hit-testing prefers the more specific tab-into zones
  zones.sort((a, b) => Number(a.kind === "edge") - Number(b.kind === "edge"));

  return new DropZones(zones);
}

/** Where among a region's stacks a panel dropped at a point goes. */
export function dropIndex<CTX extends IContextBase>(
  r: DockRegionRuntime<CTX>,
  panels: ReadonlyMap<string, DockPanel<CTX>>,
  x: number,
  y: number
): number {
  const horiz = r.side === "top" || r.side === "bottom";
  let index = 0;

  for (const stack of r.stacks) {
    const el =
      stack.mode === StackMode.TABS
        ? stack.tabs
        : (panels.get(stack.ids[0]) as HTMLElement | undefined);
    if (!el) {
      continue;
    }

    const rect = el.getBoundingClientRect();
    const past = horiz ? x > rect.x + rect.width * 0.5 : y > rect.y + rect.height * 0.5;
    if (past) {
      index++;
    }
  }

  return index;
}
