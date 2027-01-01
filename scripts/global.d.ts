// an import would make this file a module, and its declarations no longer global
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./path-controller/global.d.ts" />

/**
 * Global type augmentations for path.ux. What path-controller defines is declared in its own file.
 *
 * Window globals and Symbol extensions used throughout the codebase.
 * Many of these are debug/test helpers. Production-critical globals
 * are marked with comments.
 */

declare interface ElementCSSInlineStyle {
  style: { [k: string]: string };
}

interface SymbolConstructor {
  // used to avoid circular module references
  // so uibase can find area instances
  IsAreaTag: symbol;
}

interface PathUXDebug {
  paranoidEvents?: boolean;
  domEventAddRemove?: boolean;
  domEvents?: boolean;
  areaContextPushes?: boolean;
  areadocker?: boolean;
  drawMenuTri?: boolean;
}

interface Window {
  haveElectron?: boolean;
  haveNwjs?: boolean;
  redraw_all?: Function;
  /* ── Config & Theme (production) ────────────────────────── */
  __cconst: Record<string, unknown>;
  __theme: Record<string, unknown>;

  invertTheme: () => void;
  _exportTheme: () => string;

  /* ── Icon system ──────────────────────────────────────────── */
  _iconmanager: unknown;
  iconsheet: unknown;
  _icon: unknown;
  icongen: unknown;

  /* ── Tool system (production) ────────────────────────────── */
  ToolPropertyBase: unknown;
  _testToolStackIO: () => unknown;

  /* ── UI system ─────────────────────────────────────────────── */
  _contextWrangler: unknown;
  _menuWrangler: unknown;
  _startMenuEventWrangling: () => void;
  _sendNote: (...args: unknown[]) => void;
  _flagThemeUpdate: () => void;
  styleScrollBars: (color?: string, contrast?: number, width?: number, border?: string) => void;
  setTimeoutQueue: (fn: () => void) => void;
  _saveUIData: (...args: unknown[]) => unknown;
  _loadUIData: (...args: unknown[]) => unknown;
  _tsttag: HTMLStyleElement;
  colorpicker: unknown;

  /* ── Event system ─────────────────────────────────────────── */
  _print_evt_debug: boolean;
  _haveModal: () => boolean;
  _findScreen: () => unknown;
  testSingleMouseUpEvent: (type?: string) => void;

  /* ── Math / Vectors ───────────────────────────────────────── */
  isMobile: boolean;
  IndexRange: unknown;
  IndexRangeStack: unknown[];
  makeCompiledVectormathCode: (mode?: string) => string;

  /* ── Polyfill / compatibility ──────────────────────────────── */
  list: (iter: Iterable<unknown>) => unknown[];
  _nGlobal: typeof globalThis;
  PATHUX_CONFIG: Record<string, unknown> | undefined;

  /* ── Screen / Area management ──────────────────────────────── */
  cssText: string;
  getAreaIntName: (...args: unknown[]) => string;
  testSnapScreenVerts: (...args: unknown[]) => void;
  tabs: unknown;

  /* ── Serialization ─────────────────────────────────────────── */
  _debug__map_structs: Record<string, unknown>;
  mySafeJSONStringify: (value: unknown, replacer?: unknown, space?: unknown) => string;

  /* ── Curve system ──────────────────────────────────────────── */
  _bin_cache: Record<string, unknown>;
  bin: (...args: unknown[]) => unknown;
  _splineCache: Record<string, unknown>;
  _SplineTemplateIcons: Record<string, unknown>;

  /* ── Debug/test helpers ────────────────────────────────────── */
  __elem: HTMLElement;
  _codelem: HTMLElement;
  tree: HTMLElement;
  test_aabb_intersect_2d: () => void;
  _test_hash2: () => void;
  _testToolStackIO: () => void;
  ta: unknown;
  rc: unknown;
  cw: unknown;
  vp: unknown;
  _ToolTip: { show(text: string, screen: UIBase, x: number, y: number): { remove(): void } };
  menu: unknown;
  elem: HTMLElement | Node;
}

/** Symbol augmentations used for metadata throughout path.ux */
/* path-controller declares these three as well, without `unique`, and controller.ts assigns to ToolID. */
interface SymbolConstructor {
  ToolID: unique symbol;
  ContextID: unique symbol;
  CachedDef: unique symbol;
}

interface SymbolConstructor {
  readonly Disposable: unique symbol;
}
