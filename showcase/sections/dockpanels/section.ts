import {
  PanelDockMask,
  PanelFlags,
  simple,
  UIBase,
  type IContextBase,
  type PanelManager,
} from "path.ux";

import { registerSection } from "../registry";

/**
 * An editor whose side regions hold dockable panels. The user drags a panel to another edge,
 * floats it, groups it with another as tabs, or collapses a region to a rail. The layout is part
 * of the editor's saved state, so Save and Open bring it back.
 */
export class DockPanelsEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.DockPanelsEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-dockpanels-x",
      areaname: "showcase_dockpanels",
      uiname  : "Dock Panels",
      icon    : -1,
    };
  }

  definePanels(panels: PanelManager<CTX>) {
    panels
      .panel({
        id          : "tools",
        title       : "Tools",
        dock        : "left",
        allowedDocks: PanelDockMask.ALL,
        build: (c) => {
          c.prop("doc.formStrength");
          c.prop("doc.formEnabled");
        },
      })
      .panel({
        id   : "properties",
        title: "Properties",
        dock : "right",
        build: (c) => {
          c.prop("doc.formName");
          c.prop("doc.formMode");
        },
      })
      .panel({
        id   : "notes",
        title: "Notes",
        dock : "right",
        // a panel the user can neither close nor move
        flags: PanelFlags.NO_CLOSE | PanelFlags.PINNED,
        build: (c) => {
          c.label("This panel is pinned: it has no close button and cannot be dragged.");
        },
      });
  }

  init() {
    super.init();

    const center = this.makePanels(this.container);
    center.label(
      "Drag a panel's title bar to another edge, or float it. Collapse a panel with its triangle."
    );

    const row = center.row();
    const manager = () => this.panels!;
    row.button("Float Tools", () => manager().floatPanel("tools")).playwrightId("dock-float");
    row
      .button("Properties to left", () => manager().dockPanel("properties", "left"))
      .playwrightId("dock-left");
    row.button("Reset layout", () => manager().resetLayout()).playwrightId("dock-reset");
  }

  copy() {
    return UIBase.createElement(DockPanelsEditor.define().tagname) as DockPanelsEditor<CTX>;
  }
}
simple.Editor.register(DockPanelsEditor);

registerSection({
  name   : "Dock Panels",
  summary: "Panels that dock to the four edges, float, group as tabs and persist their layout",
  doc    : "documentation/dock_panels.md",
});
