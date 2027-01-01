import type { Container } from "../../core/ui";
import { UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import { PanelFrame } from "../../widgets/ui_panel";
import { PanelDockMask, PanelFlags, type PanelSide } from "./layout_state";
import type { PanelManager } from "./manager";

/**
 * A panel declaration, registered via PanelManager.panel() inside the
 * editor's definePanels() hook.  This is the catalog entry: it defines
 * identity, constraints, default placement, and how to build the contents.
 */
export interface PanelDef<CTX extends IContextBase = IContextBase> {
  /** Stable string id; used as the serialization key.  Never rename. */
  id: string;
  title: string;
  icon?: number;
  /** Default placement.  "float" spawns floating (rect from floatRect). */
  dock?: PanelSide | "float";
  /** Default floating rect (screen space), when dock is "float". */
  floatRect?: { pos: [number, number]; size: [number, number] };
  /** PanelDockMask bits; drop zones outside the mask never render. */
  allowedDocks?: number;
  /** PanelFlags bits. */
  flags?: number;
  /** Minimum content size in CSS pixels; either component may be omitted. */
  minSize?: [(number | undefined)?, (number | undefined)?];
  /** Maximum content size in CSS pixels; either component may be omitted.
   *  Content past the limit scrolls inside the panel. */
  maxSize?: [(number | undefined)?, (number | undefined)?];
  /**
   * Builds the panel contents.  Called once when the panel is first shown;
   * widget state is restored afterwards from the per-panel uidata blob.
   */
  build(container: Container<CTX>, panel: DockPanel<CTX>): void;
}

/**
 * Implemented by editors hosting a PanelManager . It is structural, so a
 * test can host panels outside an Area.
 */
export interface IPanelHost<CTX extends IContextBase = IContextBase> {
  readonly ctx: CTX;
  /**
   * When false, all interactive layout editing (drag, dock, float, close)
   * is disabled and the programmatic layout is authoritative.
   */
  panelLayoutEditable: boolean;
  /** Human-readable host name shown in floating panel titles for
   *  provenance (several editors of one type may be open). */
  getPanelHostTitle?(): string;
  /** Bounding rect of the host editor, used for drag drop zones. */
  getBoundingClientRect(): DOMRect;
  /** Panel managers of other visible editors of the same type; drags can
   *  drop panels onto their edge zones (same-catalog transfer). */
  getPanelPeers?(): PanelManager<CTX>[];
}

/**
 * A dockable/floatable panel.  Extends PanelFrame so rollout collapse,
 * theming, and saveData()/loadData() participation come for free; the
 * titleframe is the drag handle.
 */
export class DockPanel<CTX extends IContextBase = IContextBase> extends PanelFrame<CTX> {
  panelId = "";
  def!: PanelDef<CTX>;
  manager!: PanelManager<CTX>;
  /** Style tag backing the data-dock-hidetitle rule (see _setTitleHidden). */
  _dockTitleStyle?: HTMLStyleElement;

  static define() {
    return {
      tagname            : "dock-panel-x",
      style              : "panel",
      subclassChecksTheme: true,
    };
  }

  canDock(side: PanelSide): boolean {
    const mask = this.def.allowedDocks ?? PanelDockMask.ALL;
    const bit = {
      left  : PanelDockMask.LEFT,
      right : PanelDockMask.RIGHT,
      top   : PanelDockMask.TOP,
      bottom: PanelDockMask.BOTTOM,
    }[side];
    return !(this.def.flags! & PanelFlags.PINNED) && (mask & bit) !== 0;
  }

  canFloat(): boolean {
    const mask = this.def.allowedDocks ?? PanelDockMask.ALL;
    const flags = this.def.flags ?? 0;
    return (
      !(flags & (PanelFlags.NO_FLOAT | PanelFlags.PINNED)) && (mask & PanelDockMask.FLOAT) !== 0
    );
  }

  canClose(): boolean {
    return !((this.def.flags ?? 0) & PanelFlags.NO_CLOSE);
  }

  canCollapse(): boolean {
    return !((this.def.flags ?? 0) & PanelFlags.NO_COLLAPSE);
  }

  override get closed(): boolean {
    return super.closed;
  }

  //NO_COLLAPSE panels stay open: swallow attempts to collapse them (def is
  //assigned after construction, so an unset def means "not gated yet").
  override set closed(val: boolean) {
    if (val && this.def && !this.canCollapse()) {
      return;
    }
    super.closed = val;
  }

  /** Hide the rollout triangle and lock the panel open when NO_COLLAPSE is
   *  set.  Called from _ensurePanel once `def` is known, since makeHeader()
   *  builds the header (and the triangle) back in the constructor. */
  _applyCollapseFlag(): void {
    if (this.canCollapse()) {
      return;
    }
    this._closed = false;
    this._iconcheckWidget?.hide();
  }

  /** Hides or shows the title bar, which a tab or the rail stands in for. */
  _setTitleHidden(hidden: boolean): void {
    // RowFrame.connectedCallback sets display:flex inline whenever the panel reconnects, so the
    // title bar is hidden by an !important rule in the shadow root
    if (!this._dockTitleStyle) {
      const tag = document.createElement("style");
      tag.textContent = "[data-dock-hidetitle] { display: none !important; }\n";
      this.shadow.prepend(tag);
      this._dockTitleStyle = tag;
    }

    if (hidden) {
      this.titleframe.setAttribute("data-dock-hidetitle", "1");
    } else {
      this.titleframe.removeAttribute("data-dock-hidetitle");
    }
  }

  override _updateClosed(changed: boolean) {
    super._updateClosed(changed);
    //collapsed panels give up their footprint, not just their contents
    this.manager?._onPanelCollapse(this);
  }
}

UIBase.internalRegister(DockPanel as unknown as typeof UIBase);
