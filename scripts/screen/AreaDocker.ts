import { UIBase, saveUIData, loadUIData } from "../core/ui_base";

import * as util from "../path-controller/util/util";
import cconst from "../config/const";

import { Vector2 } from "../path-controller/util/vectormath";
import { Container } from "../core/ui";
import type { Area, ScreenArea } from "./ScreenArea";
import { Icons } from "../core/ui_base";

import type { Menu } from "../menu/menu";
import { startMenu } from "../menu/menu_ops";
import { ToolPropertyBase } from "../path-controller/toolsys/toolprop";
import type { IContextBase } from "../core/context_base";
import type { TabContainer, TabItem } from "../widgets/ui_tabs";
import { areaclasses, getAreaConstructor, makeAreasEnum } from "./area_base";
import { refuseLayoutChange } from "./fixed_layout";

function dockerdebug(...args: any[]) {
  if (cconst.DEBUG.areadocker) {
    console.warn(...args);
  }
}

export const testSnapScreenVerts = function (
  fitToSize: boolean,
  ctx: IContextBase & { propsbar: Area<IContextBase> }
) {
  const screen = ctx.screen;

  screen.unlisten();
  screen.on_resize([screen.size[0] - 75, screen.size[1]], screen.size);
  screen.on_resize = screen.updateSize = () => {};

  const p = ctx.propsbar;
  p.pos![0] += 50;
  p.owning_sarea!.loadFromPosSize();
  screen.regenBorders();

  screen.size[0] = window.innerWidth - 5;

  screen.snapScreenVerts(fitToSize);
};

export class AreaDocker<CTX extends IContextBase = IContextBase> extends Container<
  CTX,
  "AreaDocker"
> {
  _last_update_key: string | undefined;
  mpos: InstanceType<typeof Vector2>;
  needsRebuild: boolean;
  ignoreChange: number;
  tbar!: TabContainer<CTX>;
  addicon!: TabItem<CTX>;
  /** Currently-open add-editor menu attached to the `+` icon, if any. */
  addMenu: Menu<CTX> | undefined;

  constructor() {
    super();

    this._last_update_key = undefined;
    this.mpos = new Vector2();
    this.needsRebuild = true;
    this.ignoreChange = 0;
  }

  static define() {
    return {
      tagname: "area-docker-x",
      style  : "areadocker",
    };
  }

  rebuild() {
    if (!this.parentWidget) {
      return;
    }

    const sarea = this.getScreenArea();
    if (!sarea) {
      this.needsRebuild = true;
      return;
    }

    this.needsRebuild = false;
    this.ignoreChange++;

    dockerdebug("Rebuild", this.getArea());

    const uidata = (sarea.switcherData = saveUIData(this, "switcherTabs"));

    this.clear();

    const tabs = (this.tbar = this.tabs() as unknown as TabContainer<CTX>);
    tabs.on_change = this.tab_onchange.bind(this);

    //a pane can hold more editors than fit across it; wrap rather than run off the edge
    tabs.multiRow = true;
    this.updateMaxExtent();

    dockerdebug(sarea._id, sarea.area ? sarea.area._id : "(no active area)", sarea.editors);

    sarea.switcherData = uidata;

    for (const editor of sarea.editors) {
      if (editor.closed) {
        continue;
      }

      const def = getAreaConstructor(editor).define();
      let name = def.uiname;

      if (!name) {
        name = def.areaname || def.tagname.replace(/-x/, "");
        name = ToolPropertyBase.makeUIName(name);
      }

      // An editor that says what it shows gets that sentence; the rest get what the tab does,
      // which is at least not the label read back.
      const said = def.description ?? `Show ${name} in this pane`;

      // Where the close-X is off, closing is still there but nothing on screen points at it, so
      // every tab says where it went. Appended rather than replacing: what the pane shows is
      // still the more useful half of the sentence.
      const closable = cconst.closableAreaTabs;
      const tooltip = closable
        ? said
        : `${said}
Right-click the tab to close it.`;

      const tab = tabs.tab(name, editor._id, tooltip);
      const tabItem = tab._tab;

      tabItem.closable = closable;
      tabItem.ontabclose = () => this.closeEditor(editor);
      tabItem.ontabcontextmenu = (e) => this.openTabContextMenu(editor, e);

      tabItem.addEventListener("tabdragstart", (e) => {
        dockerdebug("tab drag start!", e);
      });
      tabItem.addEventListener("tabdragmove", (e) => {
        this.mpos.loadXY(e.x, e.y);

        if (!editor.areaDragToolEnabled) {
          return;
        }

        const rect = this.tbar.tbar.canvas.getBoundingClientRect();

        const m = 8;
        if (
          e.x < rect.x - m ||
          e.x > rect.x + rect.width + m ||
          e.y < rect.y - m ||
          e.y >= rect.y + rect.height + m
        ) {
          dockerdebug("tab detach!");
          e.preventDefault(); //end dragging
          this.detach(e);
        }
      });
      tabItem.addEventListener("tabdragend", (e) => {
        this.mpos.loadXY(e.x, e.y);
        dockerdebug("tab drag end!", e);
      });
    }

    const addTab = this.tbar
      .icontab(Icons.SMALL_PLUS, "add", "Add another editor to this pane")
      .noSwitch();
    addTab._tab.overrideDefault("iconPaddingRight", 8);

    dockerdebug("Add Menu Tab", addTab);

    const icon = (this.addicon = addTab._tab);

    icon.ontabclick = (e: PointerEvent) => this.on_addclick(e);
    // prevent menu from auto-closing when user pointer passes over
    // the tab item on the way to the menu.  note: we will have
    // to set a menu-id attribute when we create the menu.
    icon.setAttribute("menu-button", "true");
    icon.setAttribute("simple", "true");

    this.loadTabData(uidata);

    this.ignoreChange--;
  }

  detach(event: PointerEvent) {
    if (refuseLayoutChange(this.ctx.screen)) {
      return;
    }
    this.tbar._ensureNoModal();

    const area = this.getArea();
    const sarea = this.ctx.screen.floatArea(area);

    sarea.size.min(new Vector2().loadXY(300, 300));
    sarea.loadFromPosSize();

    const mpos = event ? new Vector2([event.x, event.y]) : this.mpos;

    dockerdebug("EVENT", event);

    if (event && event instanceof PointerEvent) {
      this.ctx.screen.moveAttachTool(sarea, mpos, document.body, event.pointerId);
    } else {
      this.ctx.screen.moveAttachTool(sarea, mpos);
    }
  }

  loadTabData(uidata: any) {
    this.ignoreChange++;
    loadUIData(this, uidata);
    this.ignoreChange--;
  }

  on_addclick(e: PointerEvent) {
    const mpos = new Vector2([e.x, e.y]);

    // prevent tab move modal p
    e.preventDefault();

    if (this.addMenu && !this.addMenu.closed) {
      this.addMenu.close();
    } else {
      this.addTabMenu(e.target! as TabItem<CTX>, mpos);
    }
  }

  tab_onchange(tab: TabItem<CTX>, event?: PointerEvent | KeyboardEvent) {
    if (this.ignoreChange) {
      return;
    }

    dockerdebug("EVENT", event);

    if (event && (!(event instanceof PointerEvent) || event.pointerType === "mouse")) {
      //event.preventDefault(); //prevent tab dragging
    }

    this.select(tab.id, event as PointerEvent | MouseEvent | KeyboardEvent);
  }

  init() {
    super.init();

    this.style["touchAction"] = "none";

    this.addEventListener("pointermove", (e) => {
      this.mpos.loadXY(e.x, e.y);
    });

    this.rebuild();
  }

  setCSS() {
    super.setCSS();
  }

  getArea(): Area<CTX> {
    let p: UIBase<CTX> | undefined = this.parentWidget;
    let lastp = p;

    const name = UIBase.getInternalName("screenarea-x");
    while (p && p.tagName.toLowerCase() !== name) {
      lastp = p;
      p = p.parentWidget;
    }

    return lastp as unknown as Area<CTX>;
  }

  /** Owning ScreenArea, or undefined when this docker is not attached. */
  getScreenArea(): ScreenArea<CTX> {
    return this.getArea().parentWidget as unknown as ScreenArea<CTX>;
  }

  flagUpdate() {
    this.needsRebuild = true;
    return this;
  }

  /**
   * Tell the tab bar how much room it has: from this docker's left edge to the right edge
   * of the tile it sits in.
   *
   * Measured off the tile rather than off anything between it and the bar, because every
   * ancestor of the bar's canvas shrink-wraps to that canvas — asking one of those would
   * hand the bar back the width it just chose. The docker is `_prepend`ed into the switcher
   * row, so its own left edge is the row's start and does not move when the bar resizes.
   */
  updateMaxExtent() {
    const bar = this.tbar;
    if (!bar) {
      return;
    }

    const sarea = this.getScreenArea();
    if (!sarea) {
      return;
    }

    const arect = sarea.getClientRects()[0];
    const drect = this.getClientRects()[0];

    if (arect && drect) {
      bar.maxExtent = Math.max(arect.x + arect.width - drect.x, 0);
    } else if (sarea.size) {
      bar.maxExtent = sarea.size[0];
    }
  }

  update() {
    super.update();

    this.updateMaxExtent();

    const active = this.tbar.getActive();
    const area = this.getArea();

    let key = this.parentWidget!._id;
    for (const area2 of (area.parentWidget! as ScreenArea<CTX>).editors) {
      key += area2._id + ":";
    }

    if (key !== this._last_update_key) {
      this._last_update_key = key;
      this.needsRebuild = true;
    }

    if (this.needsRebuild) {
      this.rebuild();
      return;
    }

    if (this.addicon) {
      const tabs = this.tbar.tbar.tabs;
      const idx = tabs.indexOf(this.addicon);
      if (idx !== tabs.length - 1) {
        this.tbar.tbar.swapTabs(this.addicon, tabs[tabs.length - 1]);
      }
    }

    if (active?._id !== area._id) {
      this.ignoreChange++;

      try {
        this.tbar.setActive(area._id);
      } catch (error) {
        util.print_stack(error as Error);
        this.needsRebuild = true;
      }

      this.ignoreChange--;
    }

    // Defensive reset — guards against re-entrant rebuilds leaving ignoreChange
    // pinned >0 and silently swallowing future tab change events.
    this.ignoreChange = 0;
  }

  select(areaId: string, event: PointerEvent | KeyboardEvent | MouseEvent) {
    dockerdebug("Tab Select!", areaId);

    const area = this.getArea();
    const sarea = area.owning_sarea!;

    const newarea = sarea.editors.find((area2) => area2._id === areaId);

    if (newarea === undefined) {
      console.error('Could not find area with id "' + areaId + '"');
      return;
    }

    if (newarea === area) {
      return;
    }

    this.ignoreChange++;

    const uidata = saveUIData(this.tbar as unknown as UIBase<CTX>, "switcherTabs");

    //switchEditor re-adopts this docker into the new active area's header
    //(ScreenArea._attachSwitcher), so the element under the pointer survives
    //the switch and any in-progress tab drag can continue on it.
    sarea.switchEditor(newarea.constructor);

    sarea.flushSetCSS();
    sarea.flushUpdate();

    this.tbar._ensureNoModal();
    this.loadTabData(uidata);
    this.setCSS();
    this.update();

    if (
      event &&
      (event instanceof PointerEvent || event instanceof MouseEvent || event instanceof TouchEvent)
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.tbar._startMove(undefined, event as PointerEvent);
    }

    sarea.switcherData = uidata;
    this.ignoreChange--;
  }

  addTabMenu(tab: TabItem<CTX>, mpos: number[] | Vector2) {
    const rect = tab.getBoundingClientRect();

    dockerdebug(tab, tab.getClientRects());

    if (!mpos) {
      mpos = this.ctx.screen.mpos;
    }

    const menu = UIBase.createElement("menu-x") as Menu<CTX>;

    menu.closeOnMouseUp = false;
    menu.ctx = this.ctx;
    menu.srcWidget = tab;
    menu.checkInit();

    const prop = makeAreasEnum();
    const sarea = this.getScreenArea();

    if (!sarea) {
      return;
    }

    for (const k in { ...prop.enum.values }) {
      // An editor is "already shown" only if it exists and is not currently
      // closed — closed editors should appear in the add menu so the user can
      // bring them back via the existing switchEditor flow.
      let ok = true;
      for (const area of sarea.editors) {
        if (getAreaConstructor(area).define().uiname === k && !area.closed) {
          ok = false;
        }
      }

      if (!ok) {
        continue;
      }

      const icon = prop.enum.icons[k];
      menu.addItemExtra(k, prop.enum.values[k], undefined, icon);
    }

    if (!rect) {
      console.warn("no rect!");
      return;
    }

    dockerdebug(mpos[0], mpos[1], rect.x, rect.y);

    menu.on_select = (val) => {
      dockerdebug("menu select", val, this.getArea().parentWidget);

      this.addMenu = undefined;

      const sarea = this.getScreenArea();
      if (sarea) {
        const cls = areaclasses[val];

        this.ignoreChange++;

        try {
          const uidata = saveUIData(this.tbar as unknown as UIBase<CTX>, "switcherTabs");

          //switchEditor re-adopts this docker into the new editor's header
          sarea.switchEditor(cls);
          dockerdebug("switching", cls);

          sarea.area!.checkInit();

          this.rebuild();
          this.loadTabData(uidata);
          sarea.switcherData = uidata;

          sarea.area!.flushUpdate();
        } catch (error) {
          util.print_stack(error as Error);
          throw error;
        } finally {
          this.ignoreChange = Math.max(this.ignoreChange - 1, 0);
        }
      }
    };

    this.addMenu = menu;
    // set the menu id so the menu wrangler knows not to
    // close the menu on hovering over addicon
    // (also see the menu-button attribute we set earlier).
    this.addicon.setAttribute("menu-id", menu.id);

    startMenu(menu, mpos[0] - 35, rect.y + rect.height, false, 0);
    return menu;
  }

  /** Soft-close an editor: hide it from the tab bar but keep its instance and
   *  UI state alive in `ScreenArea.editors` / `editormap`. If the closed
   *  editor is the active one, switches to the first remaining non-closed
   *  editor; if none remains, the tab bar is rebuilt with only the `+` tab. */
  closeEditor(editor: Area<CTX>) {
    const sarea = this.getScreenArea();
    if (!sarea) return;

    if (editor === sarea.area) {
      const other = sarea.editors.find((e) => e !== editor && !e.closed);
      if (other) {
        sarea.switchEditor(other.constructor);
      }
    }

    editor.closed = true;
    this.flagUpdate();
  }

  /** Build and show the right-click context menu for a single editor tab.
   *  Currently exposes a `Close` action; designed to grow other items later. */
  openTabContextMenu(editor: Area<CTX>, event: PointerEvent) {
    const menu = UIBase.createElement("menu-x") as Menu<CTX>;

    menu.closeOnMouseUp = false;
    menu.ctx = this.ctx;
    menu.checkInit();

    menu.addItemExtra("Close", "close", undefined, Icons.TINY_X);

    menu.on_select = (val) => {
      if (val === "close") {
        this.closeEditor(editor);
      }
    };

    startMenu(menu, event.x, event.y, false, 0);
    return menu;
  }
}

UIBase.internalRegister(AreaDocker);
