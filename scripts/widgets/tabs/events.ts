import type { IContextBase } from "../../core/context_base";
import type { TabItem } from "./item";

// TODO: integrate this more widely
export class TabClickEvent<CTX extends IContextBase = IContextBase> extends PointerEvent {
  tab: TabItem<CTX>;
  _preventTabDragging = false;

  constructor(name: string, tab: TabItem<CTX>, e: PointerEvent) {
    super(name, e);
    if (e instanceof TabClickEvent) {
      this._preventTabDragging = e._preventTabDragging;
    }
    this.tab = tab;
  }

  preventTabDragging() {
    this._preventTabDragging = true;
    return this;
  }

  clone() {
    return new TabClickEvent(this.type, this.tab, this);
  }
}

export class TabDragEvent extends PointerEvent {}

export type TabDragEvents = {
  tabclick: TabClickEvent;
  tabdragstart: PointerEvent;
  tabdragmove: PointerEvent;
  tabdragend: PointerEvent;
  tabclose: PointerEvent;
  tabcontextmenu: PointerEvent;
};
