import * as ctrlconfig from "../path-controller/config/config";
import * as util from "../path-controller/util/util";

export interface ClipboardEntry {
  name: string;
  mime: string;
  data: string | undefined;
}

const _clipboards: Record<string, ClipboardEntry> = {};

const CLIPBOARD_POLL_MS = 200;

let _clipboardTimer: number | undefined = undefined;

function readClipboard(): void {
  // a test runner can remove the document while the timer runs; a page always has one
  if (typeof document === "undefined") {
    clearInterval(_clipboardTimer);
    _clipboardTimer = undefined;
    return;
  }

  if (!document.hasFocus()) {
    return;
  }

  const cb = navigator.clipboard;
  if (!cb?.read) {
    return;
  }

  cb.read()
    .then((data) => {
      for (const item of data) {
        for (let i = 0; i < item.types.length; i++) {
          const type = item.types[i];

          if (!(type in _clipboards)) {
            _clipboards[type] = {
              name: type,
              mime: type,
              data: undefined,
            };
          }

          item
            .getType(type)
            .then((blob) => new Response(blob).text())
            .then((text) => {
              _clipboards[type].data = text;
            });
        }
      }
    })
    .catch(function () {});
}

function startClipboardReader(): void {
  if (_clipboardTimer === undefined) {
    _clipboardTimer = window.setInterval(readClipboard, CLIPBOARD_POLL_MS);
  }
}

function stopClipboardReader(): void {
  if (_clipboardTimer !== undefined) {
    window.clearInterval(_clipboardTimer);
    _clipboardTimer = undefined;
  }
}

/** Resolves to the clipboard-read PermissionStatus, or undefined where the
 * Permissions API doesn't know the descriptor (Firefox/Safari throw on it). */
async function queryClipboardPermission(): Promise<PermissionStatus | undefined> {
  const perms = navigator.permissions;
  if (!perms?.query) {
    return undefined;
  }

  try {
    return await perms.query({ name: "clipboard-read" as PermissionName });
  } catch {
    return undefined;
  }
}

function onPageLoad(cb: () => void): void {
  if (document.readyState === "complete") {
    cb();
  } else {
    window.addEventListener("load", cb, { once: true });
  }
}

function onUserGesture(cb: () => void): void {
  const events = ["pointerdown", "keydown", "touchstart"] as const;

  const handler = () => {
    for (const type of events) {
      window.removeEventListener(type, handler, true);
    }
    cb();
  };

  for (const type of events) {
    window.addEventListener(type, handler, { capture: true, passive: true });
  }
}

/* The clipboard reader is deferred instead of started on import: reading the
 * system clipboard raises the browser's permission prompt, and a prompt raised
 * during startup blocks page reloads the app may still be doing (e.g. a
 * COOP/COEP service worker refreshing to apply its headers). Waiting for `load`
 * alone isn't enough — that reload lands after it — so we also wait for the
 * first user gesture, which can't happen before the page is really up. Once the
 * user has answered, polling runs only while permission is granted. */
if (typeof document !== "undefined") {
  onPageLoad(() =>
    onUserGesture(() => {
      queryClipboardPermission().then((status) => {
        // Firefox and Safari: read() shows a Paste button on every call, so polling
        // would raise one five times a second; the app's own copies still work
        if (!status) {
          return;
        }

        const sync = () => {
          if (status.state === "granted") {
            startClipboardReader();
          } else {
            stopClipboardReader();
          }
        };

        status.addEventListener("change", sync);

        /* Still inside the gesture's transient activation, so this one read is
         * what actually raises the prompt; `sync` picks up the answer. */
        if (status.state === "prompt") {
          readClipboard();
        }

        sync();
      });
    })
  );
}

export interface DebugFlags {
  paranoidEvents?: boolean;
  screenborders?: boolean;
  areaContextPushes?: boolean;
  allBordersMovable?: boolean;
  doOnce?: boolean;
  modalEvents?: boolean;
  areaConstraintSolver?: boolean;
  datapaths?: boolean;
  lastToolPanel?: boolean;
  domEvents?: boolean;
  domEventAddRemove?: boolean;
  debugUIUpdatePerf?: boolean;
  screenAreaPosSizeAccesses?: boolean;
  buttonEvents?: boolean;
  /** Draws the safe triangle a menu holds open toward its submenu. */
  drawMenuTri?: boolean;
  [key: string]: boolean | undefined;
}

export interface IPathUXConstants {
  colorSchemeType?: "light" | "dark";
  useNumSliderTextboxes?: boolean;
  numSliderArrowLimit?: number;
  simpleNumSliders?: boolean;
  /**
   * Draws sliders, checkboxes, buttons and color buttons on software canvases. Chromium gives each
   * accelerated canvas a compositor layer, which makes a page with hundreds of them slow to pan.
   */
  softwareCanvases?: boolean;
  /** Can menus pop above dropboxes */
  menusCanPopupAbove?: boolean;
  menu_close_time?: number;
  /**
   * How long, in milliseconds, the pointer must rest on a row inside a submenu's safe triangle
   * before that row takes the hover from the open submenu.
   */
  menu_aim_delay?: number;
  doubleClickTime?: number;
  doubleClickHoldTime?: number;
  autoLoadSplineTemplates?: boolean;
  /**
   * Whether the UI runs as a touch shell. `"auto"` asks the user agent. An app sets it once, as a
   * start argument, before anything is built; read it through `isMobileUI()`.
   */
  mobile?: boolean | "auto";
  /**
   * Whether number sliders draw as buttons that open a floating panel, for a finger. `"auto"`
   * follows `isMobileUI()`. A widget's `sliderPopup` overrides it for the sliders inside it.
   */
  sliderPopups?: boolean | "auto";
  /**
   * Whether the browser's Back, Android's Back button included, closes the topmost popup, slider
   * panel or sheet instead of leaving the page. See `pushBackEntry`.
   */
  backCloses?: boolean;
  /** Add tooltip picker tools to screen area headers; on whenever `isMobileUI()` is. */
  addHelpPickers?: boolean;
  /**
   * Whether an editor tab in a screen area's tab bar carries an inline close-X.
   *
   * Turning it off does not take closing away — the tab's own context menu still offers it, and
   * every tab's tooltip starts saying so, because a way to close that nothing on screen mentions
   * is a way nobody finds.
   */
  closableAreaTabs?: boolean;
  autoSizeUpdate?: boolean;
  showPathsInToolTips?: boolean;
  enableThemeAutoUpdate?: boolean;
  useNativeToolTips?: boolean;
  noElectronMenus?: boolean;
  DEBUG?: DebugFlags;
}

interface PathUXConfigProvider extends Required<IPathUXConstants> {
  getClipboardData(desiredMimes?: string | string[]): ClipboardEntry | undefined;
  setClipboardData(name: string, mime: string, data: string): void;
  loadConstants(args: IPathUXConstants): void;
  [key: string]: unknown;
}

const cconst: PathUXConfigProvider = {
  getClipboardData(desiredMimes: string | string[] = "text/plain"): ClipboardEntry | undefined {
    if (typeof desiredMimes === "string") {
      desiredMimes = [desiredMimes];
    }

    for (const m of desiredMimes) {
      const cb = _clipboards[m];
      if (cb?.data) {
        return cb;
      }
    }
    return undefined;
  },

  setClipboardData(name: string, mime: string, data: string): void {
    _clipboards[mime] = { name, mime, data };

    const clipboard = navigator.clipboard;
    if (!clipboard) {
      return;
    }

    try {
      clipboard
        .write([
          new ClipboardItem({
            [mime]: new Blob([data], { type: mime }),
          }),
        ])
        .catch((error: unknown) => {
          if (mime.startsWith("text") && mime !== "text/plain") {
            cconst.setClipboardData(name, "text/plain", data);
          } else {
            console.error(error);
          }
        });
    } catch (error) {
      console.log((error as Error).stack);
      console.log("failed to write to system clipboard");
    }
  },

  colorSchemeType      : "light",
  useNumSliderTextboxes: true,
  numSliderArrowLimit  : 15,
  simpleNumSliders     : false,
  softwareCanvases     : true,

  menusCanPopupAbove : false,
  menu_close_time    : 100,
  menu_aim_delay     : 300,
  doubleClickTime    : 500,
  doubleClickHoldTime: 750,

  DEBUG: {
    paranoidEvents           : false,
    screenborders            : false,
    areaContextPushes        : false,
    allBordersMovable        : false,
    doOnce                   : false,
    modalEvents              : false,
    areaConstraintSolver     : false,
    datapaths                : false,
    lastToolPanel            : false,
    domEvents                : false,
    domEventAddRemove        : false,
    debugUIUpdatePerf        : false,
    screenAreaPosSizeAccesses: false,
    buttonEvents             : false,
    drawMenuTri              : false,
  },

  autoLoadSplineTemplates: true,
  mobile                 : "auto",
  sliderPopups           : "auto",
  backCloses             : false,
  addHelpPickers         : true,
  closableAreaTabs       : true,
  autoSizeUpdate         : true,
  showPathsInToolTips    : true,
  enableThemeAutoUpdate  : true,
  useNativeToolTips      : true,
  noElectronMenus        : false,

  loadConstants(args: IPathUXConstants): void {
    for (const k in args) {
      if (k === "loadConstants") continue;
      (cconst as Record<string, unknown>)[k] = (args as Record<string, unknown>)[k];
    }
    ctrlconfig.setConfig(cconst as unknown as Partial<typeof ctrlconfig.config>);
  },
};

export default cconst;

/** Whether the UI runs as a touch shell: `cconst.mobile`, or the user agent when that is "auto". */
export function isMobileUI(): boolean {
  return cconst.mobile === "auto" ? util.isMobile() : cconst.mobile;
}
window.DEBUG = cconst.DEBUG;

if (typeof document !== "undefined") {
  const cfg = document.getElementById("pathux-config");
  if (cfg) {
    cconst.loadConstants(JSON.parse(cfg.innerText) as Partial<PathUXConfigProvider>);
  }
}
if (typeof window?.PATHUX_CONFIG !== "undefined") {
  cconst.loadConstants(window.PATHUX_CONFIG as Partial<PathUXConfigProvider>);
}
