import type { IContextBase } from "../../core/context_base";
import type { PanelManager, PanelSide } from "../dock_panels";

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
