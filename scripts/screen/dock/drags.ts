import type { IContextBase } from "../../core/context_base";
import type { PanelSide } from "../dock_panels";
import { ScreenDrag } from "../screen_drag";
import type { DropZone, DropZones } from "./drop_zones";

// The drags listen to pointer events and no mouse events. Each starts from a pointerdown that
// prevents its default, which suppresses the compatibility mouse events

/** Drags a docked panel by its header, as a ghost of its title. */
export class PanelDrag<CTX extends IContextBase = IContextBase> extends ScreenDrag<CTX> {
  private readonly ghost: HTMLElement;

  /** `drop` hears a release, with the zone under it if there is one. */
  constructor(
    title: string,
    private readonly zones: DropZones<CTX>,
    private readonly drop: (zone: DropZone<CTX> | undefined, x: number, y: number) => void
  ) {
    super();

    this.ghost = document.createElement("div");
    this.ghost.style.cssText =
      "position:fixed;width:180px;height:30px;z-index:300;pointer-events:none;" +
      "background:rgba(128,128,128,0.6);border:1px solid rgba(0,0,0,0.5);" +
      "border-radius:4px;padding:4px 8px;font:12px sans-serif;overflow:hidden;";
    this.ghost.textContent = title;
    document.body.appendChild(this.ghost);
  }

  place(x: number, y: number): void {
    this.ghost.style.left = x + 8 + "px";
    this.ghost.style.top = y + 8 + "px";
    this.zones.highlight(x, y);
  }

  on_pointermove(e: PointerEvent): void {
    this.place(e.x, e.y);
  }

  on_pointerup(e: PointerEvent): void {
    this.end();
    this.drop(this.zones.at(e.x, e.y), e.x, e.y);
  }

  protected override onEnd(): void {
    this.ghost.remove();
    this.zones.remove();
  }
}

/** Moves a floating panel's frame with the pointer. */
export class FrameDrag<CTX extends IContextBase = IContextBase> extends ScreenDrag<CTX> {
  // where Escape and a cancelled pointer put the frame back
  private readonly startLeft: string;
  private readonly startTop: string;

  constructor(
    private readonly frame: HTMLElement,
    private readonly zones: DropZones<CTX>,
    private x: number,
    private y: number,
    private readonly calls: {
      moved(): void;
      ended(): void;
      drop(zone: DropZone<CTX>, x: number, y: number): void;
    }
  ) {
    super();
    this.startLeft = frame.style.left;
    this.startTop = frame.style.top;
  }

  on_pointermove(e: PointerEvent): void {
    const rect = this.frame.getBoundingClientRect();
    this.frame.style.left = rect.x + (e.x - this.x) + "px";
    this.frame.style.top = rect.y + (e.y - this.y) + "px";
    this.x = e.x;
    this.y = e.y;

    this.calls.moved();
    this.zones.highlight(e.x, e.y);
  }

  on_pointerup(e: PointerEvent): void {
    this.end();
    const zone = this.zones.at(e.x, e.y);
    if (zone) {
      this.calls.drop(zone, e.x, e.y);
    }
  }

  protected override onEnd(cancelled: boolean): void {
    this.calls.ended();
    this.zones.remove();
    if (cancelled) {
      this.frame.style.left = this.startLeft;
      this.frame.style.top = this.startTop;
    }
  }
}

/** Sizes a dock region by the grip on its inner edge. */
export class GripDrag<CTX extends IContextBase = IContextBase> extends ScreenDrag<CTX> {
  constructor(
    private readonly side: PanelSide,
    private readonly startSize: number,
    private readonly x: number,
    private readonly y: number,
    private readonly resize: (size: number) => void
  ) {
    super();
  }

  on_pointermove(e: PointerEvent): void {
    const along = this.side === "left" || this.side === "right" ? e.x - this.x : e.y - this.y;
    const grows = this.side === "left" || this.side === "top" ? along : -along;
    this.resize(Math.min(Math.max(this.startSize + grows, 80), 2000));
  }

  on_pointerup(): void {
    this.end();
  }

  protected override onEnd(cancelled: boolean): void {
    if (cancelled) {
      this.resize(this.startSize);
    }
  }
}
