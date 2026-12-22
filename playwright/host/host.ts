/**
 * The test host: a small page built on `simple.AppState` for the Playwright specs that need a
 * whole app around a widget (basic, gallery, theme_vars and the rich text specs). It has no
 * file format and no icons of its own. playwright/host/open.ts bundles and opens it.
 */

import { simple, mount, Curve1D, StringProperty, UIBase, Vector4 } from "../../scripts/pathux";
import type { Container, DataAPI, DataStruct, IContextBase } from "../../scripts/pathux";
import { HostPage } from "./page";
import { buildGallery } from "./tabs/gallery";
import { buildMarkdown } from "./tabs/markdown";
import { buildRichText } from "./tabs/richtext";
import { buildThemeEditor } from "./tabs/theme";

/** The values the host's widgets bind to, under the `data` datapath. */
export class HostData {
  angle1 = Math.PI * 0.5;
  angle2 = 90.0;
  vector_test = new Vector4();
  boolval = true;
  color = new Vector4([0, 0, 0, 1]);
  curvemap = new Curve1D();
  text = "";
  markdown = "# Notes\n\nA *bound* markdown field; its source is the property.\n";
}

/** The host's context class; simple.AppState derives the full context from it. */
export class HostContext {
  declare readonly state: HostAppState;

  get data(): HostData {
    return this.state.data;
  }

  static defineAPI(api: DataAPI, st: DataStruct) {
    const data = st.struct("data", "data", "Data", api.mapStruct(HostData, true));

    data.curve1d("curvemap", "curvemap", "curvemap");
    data
      .float("angle1", "angle1", "angle1")
      .baseUnit("radian")
      .displayUnit("degree")
      .range(-Math.PI, Math.PI);
    data
      .float("angle2", "angle2", "angle2")
      .baseUnit("degree")
      .displayUnit("radian")
      .range(-180, 180);
    data.bool("boolval", "boolval", "Bool");
    data.color4("color", "color", "Color");
    data
      .vec4("vector_test", "vector_test", "vector_test")
      .decimalPlaces(1)
      .baseUnit("radian")
      .displayUnit("degree")
      .range(-180, 180);

    const text = data.textblock("text", "text", "Text");
    if (text.data instanceof StringProperty) {
      text.data.setRichText(true);
    }
    const markdown = data.textblock("markdown", "markdown", "Markdown");
    if (markdown.data instanceof StringProperty) {
      markdown.data.setRichText("markdown");
    }

    return st;
  }
}

/** The one editor the host's screen holds: the tabs of page.tsx. */
export class HostEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static define() {
    return {
      tagname : "host-editor-x",
      areaname: "host",
      uiname  : "Host",
      icon    : -1,
    };
  }

  init() {
    super.init();
    this.style.overflowY = "scroll";
    this.doOnce(this.build);
  }

  build() {
    if (!this.ctx) {
      this.doOnce(this.build);
      return;
    }

    const ctx = this.ctx;
    mount(
      ctx,
      this.container,
      HostPage({
        themeEditor: buildThemeEditor,
        eventStrip: (con: Container) => {
          con.dataPrefix = "";
          const bval = con.prop("data.boolval");
          const color = con.prop("data.color");

          color.dependsOn("hidden", bval, "value").invert();
        },
        galleryTab : (tab) => buildGallery(tab, ctx),
        richTextTab: (tab) => buildRichText(tab, ctx),
        markdownTab: (tab) => buildMarkdown(tab, ctx),
      })
    );

    this.container.flushUpdate();
  }

  copy() {
    return UIBase.createElement(HostEditor.define().tagname) as HostEditor<CTX>;
  }
}
simple.Editor.register(HostEditor);

export class HostAppState extends simple.AppState {
  data = new HostData();

  constructor() {
    super(HostContext);
    this.defaultEditorClass = HostEditor;
  }
}

function registerMenus(state: HostAppState) {
  simple.Editor.registerAppMenu((_ctx, container) => {
    const con = container as Container;

    con.menu("File", [["Reload", () => location.reload()]]).playwrightId("menu-file");
    con.menu("Edit", ["app.undo()", "app.redo()"]).playwrightId("menu-edit");
    con.menu("Session", [["Clear Undo History", () => state.reset()]]).playwrightId("menu-session");
  });
}

/** Starts the host. Called once by index.html. */
export function start() {
  const state = new HostAppState();
  registerMenus(state);

  state.start({
    registerSaveOpenOps: false,
    mobile             : false,
    // the specs read path.ux's own tooltip element, which native tooltips never make
    useNativeToolTips  : false,
  });

  window._appstate = {
    toolstack: state.toolstack,
    viewctx  : state.ctx as unknown as HostContext,
  };

  return state;
}
