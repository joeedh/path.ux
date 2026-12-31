import { afterEach, beforeAll } from "vitest";
import "../../scripts/pathux";
import { iconmanager } from "../../scripts/core/ui_base";
import { AppState, StartArgs } from "../../scripts/simple/app";
import { Editor } from "../../scripts/simple/editor";
import cconst from "../../scripts/config/const";
import { modalstack, popModalLight } from "../../scripts/path-controller/util/simple_events";
import type { DataAPI } from "../../scripts/path-controller/controller/controller";
import type { Screen } from "../../scripts/screen/FrameManager";

// A simple app with a real screen in happy-dom, for the fixed layout and the screen slots

class TestContext {
  static defineAPI(_api: DataAPI, st: unknown) {
    return st;
  }
}

/** An editor with the simple framework's header, so a tab bar and a header menu are built. */
export class FirstEditor extends Editor {
  static define() {
    return { tagname: "fixed-layout-first-x", areaname: "fixed_layout_first", uiname: "First" };
  }
}
Editor.register(FirstEditor);

/** A second editor, for a layout that differs from the first one's. */
export class SecondEditor extends Editor {
  static define() {
    return { tagname: "fixed-layout-second-x", areaname: "fixed_layout_second", uiname: "Second" };
  }
}
Editor.register(SecondEditor);

/** New as an app writes it, since the base's default needs a context class this one lacks. */
class TestAppState extends AppState {
  override createNewFile() {
    this.reset();
    this.clearOtherScreen();
    this.makeScreen();
    this.documentReplaced();
  }
}

let started = false;
const apps: AppState[] = [];

/** Starts an app whose screen holds one `FirstEditor`, with or without the fixed layout. */
export function startApp(fixedLayout: boolean): AppState {
  const state = new TestAppState(TestContext);
  state.defaultEditorClass = FirstEditor;
  apps.push(state);
  const args = Object.assign(new StartArgs(), {
    fixedLayout,
    iconsheet: {} as HTMLImageElement,
  });

  // start() defines window.C once, and a second definition throws
  if (!started) {
    started = true;
    state.start(args);
  } else {
    state.startArgs = args;
    state.makeScreen();
  }
  return state;
}

/** Stops the update timer and the listeners of each screen `startApp` made. Runs after each test. */
export function stopApps() {
  for (const app of apps.splice(0)) {
    app.screen?.unlisten();
  }
}

/** Every element under `root`, through the shadow roots. */
export function deepElements(root: Element | ShadowRoot): Element[] {
  const out: Element[] = [];
  for (const child of Array.from(root.children)) {
    out.push(child);
    if (child.shadowRoot) {
      out.push(...deepElements(child.shadowRoot));
    }
    out.push(...deepElements(child));
  }
  return out;
}

/** The area tab bars built on `screen`. */
export function tabBars(screen: Screen): Element[] {
  return deepElements(screen.shadowRoot!).filter((el) => el.tagName.includes("AREA-DOCKER"));
}

/** Each area's position and size, as numbers. */
export function layoutOf(screen: Screen) {
  return screen.sareas.map((sarea) => [...sarea.pos, ...sarea.size].map(Math.round));
}

beforeAll(() => {
  // happy-dom's style sheets have no `rules`
  if (!("rules" in CSSStyleSheet.prototype)) {
    Object.defineProperty(CSSStyleSheet.prototype, "rules", {
      get() {
        return (this as CSSStyleSheet).cssRules ?? [];
      },
    });
  }
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  cconst.mobile = "auto";
  stopApps();
  document.body.innerHTML = "";
});
