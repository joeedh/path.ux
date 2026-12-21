import { ColumnFrame } from "../../core/ui_containers";
import type { IContextBase } from "../../core/context_base";
import { UIBase } from "../../core/ui_base";
import type { TabContainer } from "./container";
import type { TabItem } from "./item";

const isForwardAttr = (n: string) => n.startsWith("data-");

export class TabItemContainer<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "TabItemContainer"
> {
  declare name: string;

  static define() {
    return {
      ...ColumnFrame.define(),
      tagname: "tab-item-container-x",
    };
  }

  declare parentTabs: TabContainer<CTX>;
  declare _tab: TabItem<CTX>;

  // forward data- custom attributes
  getAttribute(name: string): string | null {
    return isForwardAttr(name) ? this._tab.getAttribute(name) : super.getAttribute(name);
  }
  setAttribute(name: string, value: string): void {
    if (isForwardAttr(name)) {
      this._tab.setAttribute(name, value);
    } else {
      super.setAttribute(name, value);
    }
  }

  noSwitch(): this {
    this._tab.noSwitch = true as unknown as boolean; // Depending on UIBase types, noSwitch might not be officially exposed, but we carry behavior.
    return this;
  }

  get ontabclick(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabclick;
  }
  set ontabclick(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabclick = v;
  }

  get ontabdragmove(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabdragmove;
  }
  set ontabdragmove(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabdragmove = v;
  }

  get ontabdragstart(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabdragstart;
  }
  set ontabdragstart(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabdragstart = v;
  }

  get ontabdragend(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabdragend;
  }
  set ontabdragend(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabdragend = v;
  }

  get ontabclose(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabclose;
  }
  set ontabclose(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabclose = v;
  }

  get ontabcontextmenu(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabcontextmenu;
  }
  set ontabcontextmenu(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabcontextmenu = v;
  }
}
UIBase.internalRegister(TabItemContainer);
