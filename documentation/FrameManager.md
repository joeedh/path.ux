<!-- toc -->

- [FrameManager: Screens, Areas, and Dockable Panels](#framemanager-screens-areas-and-dockable-panels)
  - [Where the code is](#where-the-code-is)
  - [Defining an editor](#defining-an-editor)
    - [AreaFlags](#areaflags)
    - [A fixed layout](#a-fixed-layout)
    - [Two layouts in one file](#two-layouts-in-one-file)
    - [Size constraints](#size-constraints)
    - [Lifecycle hooks](#lifecycle-hooks)
  - [Setting up a screen](#setting-up-a-screen)
  - [The screen mesh](#the-screen-mesh)
    - [Layout operations](#layout-operations)
  - [Multiple editors per tile: the AreaDocker](#multiple-editors-per-tile-the-areadocker)
  - [Context integration](#context-integration)
  - [Keymaps and key events](#keymaps-and-key-events)
  - [Serialization](#serialization)
  - [Dockable panels](#dockable-panels)
  - [Popups and utilities](#popups-and-utilities)
    - [Sheet areas](#sheet-areas)
    - [Closing with Back](#closing-with-back)
    - [Finding elements](#finding-elements)
  - [Debugging aids](#debugging-aids)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

# FrameManager: Screens, Areas, and Dockable Panels

The FrameManager module (`scripts/screen/`) is path.ux's tiled window
manager, modeled on Blender's screen system. A **Screen** fills the page
with a mesh of non-overlapping tiles; each tile is a **ScreenArea** that
hosts one or more **Area** (editor) instances with a tab bar to switch
between them. Users resize tiles by dragging the borders between them,
split/merge tiles from a border menu, tear editors out into floating
windows by dragging their tabs, and — within an editor — rearrange
dockable panels. The whole arrangement serializes with nstructjs.

Core classes:

| Class          | Element           | Role                                                                   |
| -------------- | ----------------- | ---------------------------------------------------------------------- |
| `Screen`       | `pathux-screen-x` | Root workspace: owns the tile mesh, update loop, popups, global keymap |
| `ScreenArea`   | `screenarea-x`    | One tile: position/size, a set of editors, the active editor           |
| `Area`         | (per editor)      | Editor base class; your subclasses implement actual UI                 |
| `ScreenBorder` | `screenborder-x`  | Draggable border between tiles (part of the screen mesh)               |
| `AreaDocker`   | `area-docker-x`   | The editor tab bar in a tile's header                                  |
| `PanelManager` | —                 | Dockable/floatable panels inside one editor (see below)                |

`simple.Editor` (`scripts/simple/editor.ts`) is a convenience Area
subclass used by the `simple` app framework; `simple.AppState.makeScreen()`
performs the screen setup described below automatically.

## Where the code is

`Screen` holds the fields and the public methods. Most of the work is in `scripts/screen/frame/`, in functions
that take the screen as their first argument, and the methods call them.

| Module             | What it does                                                             |
| ------------------ | ------------------------------------------------------------------------ |
| `mesh_build.ts`    | Makes, removes, finds and moves borders and verts                        |
| `solver.ts`        | Applies size limits, fits the mesh to the screen, scales it on a resize  |
| `layout_ops.ts`    | Splits, collapses, replaces, removes and floats tiles                    |
| `commit.ts`        | Ends every layout operation: mesh, limits, CSS and updates, in one order |
| `drop.ts`          | Decides what a dropped tile does (`planDrop`), and does it (`applyDrop`) |
| `update_pass.ts`   | Walks the widgets in timed steps, and numbers them for the tab key       |
| `keys.ts`          | Sends key events to keymaps and editors                                  |
| `lifecycle.ts`     | Copies, clears, destroys and loads a screen                              |
| `global_css.ts`    | Merges global CSS and styles the scrollbars                              |
| `debug_overlay.ts` | Draws the mesh while `DEBUG.screenborders` is on                         |

- These modules are internal. An app calls the methods of `Screen`, and the `pathux` barrel exports none of them.
- Apps override `Screen` methods such as `regenBorders`, `on_resize` and `setCSS`. A function in `frame/` that needs
  another operation calls `screen.method()`, never the function in the next module, or the override is skipped.
  No type check finds that mistake.

## Defining an editor

Subclass `Area` (or `simple.Editor`), describe it in `static define()`,
and register it:

```ts
import { Area, AreaFlags, nstructjs } from "pathux";

export class MyEditor extends Area {
  static define() {
    return {
      tagname    : "my-editor-x", //custom element name
      areaname   : "my_editor", //stable key, used in serialization
      apiname    : "myEditor", //optional: name in the data API
      uiname     : "My Editor", //label in the editor-switcher menu
      //optional: the pane tab's tooltip, whole. Say what the editor shows;
      //without one the tab falls back to "Show <uiname> in this pane".
      description: "Show the scene being edited in this pane",
      icon       : Icons.EDITOR, //optional switcher icon
      flag       : 0, //AreaFlags bits
      //bitmask of BorderMask.LEFT/BOTTOM/RIGHT/TOP: borders the user
      //cannot move (e.g. a fixed-height menu bar locks all four)
      borderLock : 0,
    };
  }

  init() {
    super.init();

    const container = document.createElement("container-x");
    this.shadow.appendChild(container);

    this.makeHeader(container); //editor tab bar + notification area
    //...build UI in container
  }
}

MyEditor.STRUCT = nstructjs.inherit(MyEditor, Area) + `\n}`;
nstructjs.register(MyEditor);
Area.register(MyEditor);
```

`Area.register` adds the class to the editor registry (`areaclasses`),
which drives the switcher tab bar's `+` menu, serialization by
`areaname`, and `Area.makeAreasEnum()`.

### AreaFlags

| Flag                     | Effect                                                      |
| ------------------------ | ----------------------------------------------------------- |
| `HIDDEN`                 | Excluded from the editor-switcher menu                      |
| `FLOATING`               | Area floats above the tile mesh (set by `Screen.floatArea`) |
| `INDEPENDENT`            | Excluded from the screen mesh (not resized with it)         |
| `NO_SWITCHER`            | `makeHeader` omits the editor tab bar                       |
| `NO_HEADER_CONTEXT_MENU` | No right-click split/collapse menu on the header            |
| `NO_COLLAPSE`            | The tile's borders refuse to collapse/merge it away         |
| `NO_HEADER`              | No header at all: no tab bar, help picker or note area      |

`NO_HEADER` can come from `define().flag` or be set later on a built area with
`area.setNoHeader(on)`, which builds the header again through `makeHeader`.

- `makeHeader` still returns a row, kept out of the DOM, so a subclass that adds its controls to
  the row needs no special case. Those controls are never drawn.
- `area.helppicker` and `area.noteArea` are undefined, and `getBarHeight()` is 0.
- `setNoHeader(false)` brings the header back with the subclass's controls. On a docked layout the
  tile's tab bar is kept aside while the header is gone, and adopted again.

### A fixed layout

Every flag above is per area. `Screen.fixedLayout` locks the whole screen. A simple app turns
it on with the `fixedLayout` start argument, and `AppState.setupScreen` applies it to every
screen that `makeScreen` builds or a file loads. While it is on:

- `isBorderMovable` answers false for every border, which also silences the border menu.
- `makeHeader` builds no tab bar and binds no header menu, as `NO_SWITCHER` and
  `NO_HEADER_CONTEXT_MENU` do. `Area.layoutFixed` reads the switch.
- `collapseArea`, `floatArea`, `AreaDocker.detach` and the screen's split, remove, drag,
  move-attach and resize tools refuse. Each reports the reason through the refusal reporter.
- Dock panels act as if `panelLayoutEditable` were false.
- `splitArea` called by code still splits, so an app builds its layout under the switch.
- The simple app adds no menu bar, since a fixed shell builds its own.

### Two layouts in one file

A simple app's file keeps a desktop layout and a touch layout, chosen by `isMobileUI()`.

- Loading takes the running shell's layout. A file with none for it keeps the current screen;
  its areas still hear `on_fileload`.
- Saving writes the running shell's screen into its own slot and writes the other slot back as
  it was read, held as a string in `AppState.otherScreen`. A save never makes a layout for the
  other shell. New empties the held slot through `clearOtherScreen()`.
- Each slot is a self-describing string with its own schema, version and format, so it survives
  being carried by a build that does not register its editors, or by a file saved in the other
  format.
- A file from before the slots has one screen. It loads as the desktop layout.
- A file saved without `doScreen` writes both slots empty, and loading one without `doScreen`
  leaves the held slot alone.

### Size constraints

`this.minSize = [w, h]` and `this.maxSize = [w, h]` (components may be
`undefined` for "unconstrained") clamp the owning tile. The screen's
constraint solver (`solveAreaConstraints`) enforces them whenever borders
move or the window resizes, pushing shared borders as needed. A menu-bar
editor, for example, pins `minSize[1] = maxSize[1] = barHeight` and locks
its borders.

### Lifecycle hooks

- `init()` — build the DOM. Runs once, deferred until `ctx` is set.
- `on_area_active()` / `on_area_inactive()` — the editor became / stopped
  being the tile's visible editor. **Call super**: the base class shows
  and hides the editor's floating dock panels.
- `on_area_focus()` / `on_area_blur()` — the tile became or stopped being the active one, which takes the
  keys. The pointer entering a tile makes it active; the pointer leaving the screen changes nothing.
- `on_resize(size)` — the tile changed size.
- `draw()` — called via `Screen.draw()` for canvas-style editors.
- `on_fileload(isActiveEditor)` — a new file was loaded.
- `copy()` — clone this editor for tile splits. Implement it; the base
  class only warns and returns an empty instance.
- `getKeyMaps()` — return this editor's `KeyMap` list (defaults to
  `[this.keymap]` when set).
- `makeHeader(container)` — builds the standard header: the shared
  editor tab bar (unless `NO_SWITCHER`), a notification area
  (`noteframe-x`), and the right-click screen menu. Returns the header
  row so you can append editor-specific controls.

## Setting up a screen

```ts
import { UIBase, Screen, ScreenArea, startEvents } from "pathux";

const screen = UIBase.constructElement<Screen>("pathux-screen-x", myContext);
document.body.appendChild(screen);

const sarea = UIBase.constructElement<ScreenArea>("screenarea-x", myContext);
sarea.switchEditor(MyEditor); //instantiate + activate an editor
screen.appendChild(sarea); //registers the tile, builds borders

screen.listen(); //start the update timer (~150ms)
screen.completeUpdate();
```

Notes:

- `screen.listen()` polls `screen.update()` on a timer; `unlisten()`
  stops it. `update()` runs an incremental generator that walks the
  widget tree in ~20ms slices; `completeUpdate()` drains it synchronously.
- A widget that throws from `update()` does not stop the others. The timed pass logs the error, and
  `completeUpdate()` throws the first one after it has updated every widget.
- Each screen has its own update pass. `screen.purgeUpdateStack()` ends it, and the exported
  `purgeUpdateStack()` ends the pass of every screen.
- `screen.addEventListener("resize", cb)` calls `cb(oldSize)` once for each resize, after the tiles have settled.
- By default the screen tracks the browser window size. Set the
  `inherit-scale` attribute (or `screen.fullScreen = false`) to size it
  from its own CSS instead. `setPosSize(x, y, w, h)` sets an explicit
  geometry.
- `startEvents(() => ctx.screen)` (called by `listen()`) installs the
  global `keydown` hotkey handler; see [Keymaps](#keymaps-and-key-events).
- In a touch shell (`isMobileUI()`), while a text field has focus, a
  full-window screen keeps its height when the window gets shorter,
  which is what an on-screen keyboard does. The new height is applied
  once the field loses the focus; a taller window is applied at once. A
  change of width is applied at once. The focused field is scrolled
  above the keyboard inside its own area (`keyboard_viewport.ts`). An
  app pairs this with `interactive-widget=resizes-visual` in its viewport
  meta tag.
- `screen.mergeGlobalCSS(cssTextOrSheet)` merges rules into the style
  sheet that every widget shadow root copies. It returns a promise, which resolves once the rules are in.
- With the `simple` framework all of this is `new AppState(...).start()`.

## The screen mesh

Tiles are kept non-overlapping by a shared vertex/border mesh
(`FrameManager_mesh.ts`): each `ScreenArea` contributes four
`ScreenVert`s and four `ScreenBorder`s (sides are indexed
left=0, bottom=1, right=2, top=3 — see `BorderSides`); coincident
verts/borders are shared between neighboring tiles, and
`ScreenHalfEdge`s record which tiles touch each border. `ScreenBorder` is
itself a DOM element that renders the border line and handles drag-resize
(`AreaResizeTool`); dragging moves every collinear border segment
(`walkBorderLine`) so tile edges stay aligned.

The mesh is derived data: `regenBorders()` (alias `regenScreenMesh()`)
rebuilds it from tile pos/size whenever the layout changes.
`snapScreenVerts()` fits the mesh to the screen size, and
`solveAreaConstraints()` iterates min/max-size enforcement. Borders that
may not move — outer screen edges, `borderLock`ed sides — render inert
(`isBorderMovable`); `screen.allBordersMovable = true` overrides for
debugging.

### Layout operations

Programmatic:

```ts
screen.splitArea(sarea, 0.5, true); //split at t, horiz=rows; a 4th arg of true activates the new area
screen.collapseArea(sarea); //merge into a neighbor
screen.removeArea(sarea); //remove outright
screen.replaceArea(dst, src); //swap a tile in place
screen.floatArea(area); //tear an editor into a floating tile
screen.setActiveArea(sarea); //give a tile the keys, or none with undefined
```

- `collapseArea` returns the screen, or `undefined` when it refuses. It refuses when no side of the tile is open. A
  side is open when the neighbors there cover it exactly and neither a border lock nor `NO_COLLAPSE` holds it. If the
  call names a border, a lock on that side is enough to refuse.
- A tile beside a stack gives its space to the whole stack.
- `screen.sareas.active` is `undefined` after `removeArea` takes the active tile. After `collapseArea` it is a tile
  that grew.
- When `collapseArea`, `removeArea` or `replaceArea` returns, the mesh matches the tiles and the size limits have been
  applied. `collapseArea` has also updated every widget; the other two leave that to the timed pass.
- Every call that changes the layout replaces the `ScreenBorder` elements. Find a border again through `sarea._borders`, and do not keep one.

What dropping a dragged tile does:

| Dropped on                    | The dragged tile docked                     | The dragged tile floating        |
| ----------------------------- | ------------------------------------------- | -------------------------------- |
| The middle of a neighbor      | Grows over it                               | Hands over its editors, and goes |
| The middle of another tile    | Takes its place, or a copy does             | Hands over its editors, and goes |
| An edge box                   | Takes that part of the tile, or a copy does | Takes that part of the tile      |
| The middle of the tile itself | Nothing                                     | Cannot happen                    |

- A neighbor here shares a whole side with the dragged tile.
- A copy lands, and the dragged tile stays, when taking it out would leave a hole. It leaves none if it is as wide or
  as high as the screen. An edge box of a neighbor always gets a copy.
- An editor handed over replaces one of the same kind. The other editors of the tile stay as tabs.

Interactive. Each is a `ScreenTool` (`FrameManager_ops.ts`), a `ToolHandler` with no op, which never
reaches the toolstack:

- **Drag a border** — resize the adjoining tiles (`AreaResizeTool`, which the border starts through
  `screen.resizeBorderTool()`).
- **Double-click or double-tap a border or header** — menu with _Split Area_ /
  _Collapse Area_ (`SplitTool`, `RemoveAreaTool`). The same tools are
  callable as `screen.splitTool()` / `screen.removeAreaTool()`. Each acts on
  the tile of the next press and ignores a release, so a menu row can start it.
- **Drag an editor's tab off the tab bar** — floats the editor and starts
  `AreaMoveAttachTool`, which re-attaches it where dropped (drop-position
  preview included) or leaves it floating. Set
  `area.areaDragToolEnabled = false` to disable tearing a specific editor
  out.
- `screen.hintPickerTool(watcher?)` — click-to-inspect tooltips (`ToolTipViewer`). An app that
  wants to explain the picker passes a `HelpPickerWatcher`: `shown(element, touch)` and `hidden()`
  as help comes up and goes, and `ended()` once at the end.

Floating tiles (`sarea.floating === true`) sit above the mesh with
independent borders; `sarea.bringToFront()` raises one.

## Multiple editors per tile: the AreaDocker

A `ScreenArea` keeps every editor ever shown in it alive in
`sarea.editors` / `sarea.editormap` (one instance per editor class);
`sarea.area` is the active one. `sarea.switchEditor(EditorClass)`
instantiates on first use and swaps the DOM, firing
`on_area_inactive`/`on_area_active` on the outgoing/incoming editors.
Inactive editors keep their full UI state but are skipped by the update
loop.

`switchEditor(EditorClass, {deleteExisting: true})` first **destroys**
every other editor in the tile — each one is removed from the DOM,
`_ondestroy`ed, and dropped from `editors`/`editormap` — so the tile is
left holding only the new editor. An existing instance of the target
class is kept and reused, UI state intact, rather than being recreated.
This is the hard counterpart to `area.closed` (below): closing hides a
tab and keeps the instance, deleting throws the instance away.

The **AreaDocker** is the tab bar in the header. Each tile owns a single
docker instance which the active editor _adopts_ into its header
(`ScreenArea._attachSwitcher`) — so tab UI state and even an in-progress
tab drag survive editor switches. Its affordances:

- Click a tab: `switchEditor` to that editor.
- `+` tab: menu of registered editor classes (from `areaclasses`) not
  already shown in the tile.
- Tab close `×` (and right-click → _Close_): **soft-closes** the editor —
  `area.closed = true` hides its tab but keeps the instance and its UI
  state; re-adding it from the `+` menu (or any `switchEditor` call)
  restores it as it was. `closed` round-trips through `Area.STRUCT`.
- Dragging a tab past the bar detaches the editor into a floating tile
  (see layout operations above).

## Context integration

Editors participate in the data-path context system (see
[controller.md](controller.md)) through the **AreaWrangler**
(`contextWrangler`): a per-editor-class stack of "which instance is
active". Wrap event handling that runs outside the normal update flow in:

```ts
area.push_ctx_active();
try {
  //code that resolves paths like "view2d.zoomfac"
} finally {
  area.pop_ctx_active();
}
```

`Area.getActiveArea(MyEditor)` returns the innermost/most recent instance,
which is how a `ContextOverlay` typically exposes editors:

```ts
class MyContext {
  get view2d() {
    return Area.getActiveArea(View2D);
  }
}
```

The screen keeps the stacks fresh from mouse-over/focus events; modal
operators lock them (`AreaWrangler.lock`) so popups don't retarget.
`area.buildDataPath()` returns the editor's own path
(`screen.sareas[i].editors[j]`) for editor-settings bindings.

## Keymaps and key events

`startEvents()` routes window `keydown` to `screen.on_keydown`, which:

1. Skips if a textbox has focus or a modal operator is running.
2. Tries the active editor's `getKeyMaps()` (with its context pushed).
3. Falls back to `screen.keymap`.
4. If `screen.testAllKeyMaps` is set, tries every visible editor.
5. Calls `on_keydown` of the active tile, if no keymap took the key. That tile also gets the key-up.

`screen.getHotKey("tool.path")` finds the hotkey bound to a tool path for
display in menus. It compares whole paths, so `app.undo` does not find a hotkey for `app.undo_all`.
`stopEvents()` / `setKeyboardOpts(opts)` manage the global listener, and `setKeyboardDom(window)` moves it to
another window.

## Serialization

Screens serialize through nstructjs (see [nstructjs.md](nstructjs.md)):

```
pathux.Screen     { size, pos, sareas, idgen, uidata }
pathux.ScreenArea { pos, size, editors, area /*active areaname*/ }
pathux.Area       { flag, saved_uidata, closed, panelLayout }
```

- Editor subclasses must have their own registered STRUCT inheriting
  `pathux.Area` (the `Area.register`/`nstructjs.inherit` pattern above;
  `simple.Editor.register` does it for you).
- Widget state inside each editor is captured as a `saveUIData` blob
  (`saved_uidata`) and replayed in `afterSTRUCT` once `ctx` is ready —
  panel open/closed states, tab selections, etc. survive without
  serializing widgets themselves.
- `panelLayout` carries the dock-panel layout (next section).
- A JSON path (`toJSON`/`loadJSON`/`Screen.fromJSON`) also exists.

After reading a screen with nstructjs, append it, then call
`screen.afterSTRUCT()`, `_init()`, and `listen()` (the `simple`
framework's file code does this).

## Dockable panels

Editors can host dockable/floatable **panels** — collapsible sections the
user rearranges inside the editor — via a `PanelManager`
(`scripts/screen/dock_panels.ts`). This is a separate, finer-grained
layer than screen tiles: tiles partition the screen between editors;
panels arrange tool UI _within_ one editor.

Declare panels in the `definePanels()` hook and build the frame with
`makePanels()`:

```ts
class MyEditor extends Editor {
  definePanels(panels: PanelManager) {
    panels.panel({
      id          : "tools", //stable id — the serialization key
      title       : "Tools",
      dock        : "left", //default: left/right/top/bottom/"float"
      flags       : PanelFlags.NO_CLOSE,
      allowedDocks: PanelDockMask.LEFT | PanelDockMask.RIGHT | PanelDockMask.FLOAT,
      minSize     : [120, undefined], //content clamps, each component optional
      maxSize     : [undefined, 300], //content past maxSize scrolls
      build: (c, panel) => {
        c.prop("tool.strength");
      },
    });
  }

  init() {
    super.init();
    const center = this.makePanels(this.container);
    //build the editor's main content into `center`
  }
}
```

What users get, all persistent:

- **Four edge regions** around the editor's center content, each with a
  resize grip. Panels are rollouts (`PanelFrame`) whose triangle collapses
  them to their header — a collapsed panel gives up its footprint, and a
  region whose panels are all collapsed shrinks to a header strip.
- **Drag-to-dock**: dragging a panel's title bar shows edge drop zones
  (blue) and per-panel "tab into" zones (green). Dropping on a panel
  merges the two into a **tab group**; dragging a tab out of the group's
  bar detaches it again. Regions can also present all their panels as one
  tab group (`setStackMode`) or as a slim edge **rail**
  (`setEdgeMode(side, RegionMode.RAIL)`).
- **Floating panels** in screen-level frames with provenance titles and a
  hover tether back to the owning editor; they hide with the editor
  (which is why `on_area_active`/`on_area_inactive` overrides must call
  super) and can be dropped onto any same-type editor's zones
  (cross-editor transfer).
- **Per-edge hotkeys**: `panels.toggleEdge("left")` etc. are designed to
  be bound in `getKeyMaps()`.

`Area` implements the panel system's host interface: it supplies the
provenance title (`getPanelHostTitle`, from `define().uiname`), finds
same-type peers for cross-editor drops (`getPanelPeers`), and embeds the
layout in `Area.STRUCT` (`panelLayout`), which `makePanels()` applies on
load — unknown panel ids are dropped and new ones get their declared
defaults, so catalogs can evolve. Set `area.panelLayoutEditable = false`
to disable all interactive panel rearrangement and make the programmatic
layout authoritative.

The imperative API (`dockPanel`, `dockPanelInto`, `floatPanel`,
`closePanel`/`showPanel`, `resetLayout`, `setEdgeSize`, …), the
constraint flags, and implementation notes are documented in
[dock_panels.md](dock_panels.md).

## Popups and utilities

The popup machinery lives in `scripts/screen/FrameManager_popup.ts`
(`makePopup`, `clampPopup`, `addPopup`/`removePopup` from `popup_list.ts`, and the exported
`PopupContainer` interface — a `Container` with an `end()` method, which
is what `screen.popup` returns). Popup and menu z-order comes from the
`ZIndexes` constants in `scripts/screen/constants.ts`. `screen.popup`
is a thin delegate into that module.

- `screen.popupMenu(menu, x, y)` — show a `Menu` widget.
- `screen.popup(owner, x, y, closeOnMouseOut)` — an auto-dismissing popup
  container, kept inside the window. Escape always closes it; which pointer
  gestures outside it do is `closeOnMouseOut`, a `PopupCloseMode`:

  | Value            | Closes on                                       |
  | ---------------- | ----------------------------------------------- |
  | `true` (default) | a press outside, and the pointer moving outside |
  | `false`          | neither; only Escape and `end()`                |
  | `"click"`        | a press outside                                 |
  | `"move"`         | the pointer moving outside                      |
  | `"click-move"`   | both, the same as `true`                        |

  `"click"` is what a popup the user browses before confirming wants — a
  picker or a form — since the default closes it as soon as the pointer
  leaves.

  Two further parameters follow `popupDelay`. `closeEventSource` is where the
  closing gestures are listened for, `screen` by default; pass `window` to see
  a press before anything in the page does, which is what a popup that means to
  consume its own dismissing press needs. `mouseOutCloseTimeout` (100ms) is how
  long the pointer must sit outside before a move closes it — a press is not
  throttled, only sampled moves are.

  The gestures are read from pointer events, so a hit test walks `parentWidget`
  from what was pressed up to the container. A widget that appends children to
  its shadow root rather than adding them has to set their `parentWidget`
  itself, or a press inside it reads as a press outside the popup.

- `screen.draggablePopup(x, y)` — a `drag-box-x` the user can move.
- `screen.popupArea(EditorClass, args?)` — a whole editor in a popup frame. It is a floating,
  independent screen area, so a saved layout leaves it out. `args` is a `PopupAreaArgs`:
  - `width`, `height`, `pos`, `title`, `titlebar` and `addEscapeKeyHandler` shape the frame.
  - `flag` is ORed into the editor's area flags before its `init`, so `AreaFlags.NO_HEADER`
    takes effect on the first build.
  - `configure(area)` runs on the new editor before its `init`, after `flag`. It comes from
    `SwitchEditorOptions.configure`, which `switchEditor` runs on any editor it makes.
  - The frame reads the theme keys `PopupBorderWidth` and `PopupShadow`, falling back to 1 px
    and `0 6px 24px rgba(0,0,0,0.45)`.

### Sheet areas

`screen.popupArea(EditorClass, { sheet: { height, bottomInset, headHeight } })` opens a sheet:
a popup area that rises from the bottom of the screen, as a phone's sheets do. The code is in
`scripts/screen/sheet_area.ts`.

- It spans the screen's width and sits `bottomInset` pixels above the bottom, `height` pixels
  high, head included. It is placed again on every screen resize.
- There is no titlebar. `sarea.sheet.head` is a column `headHeight` pixels high above the editor,
  which the app fills with its own grip, title and buttons.
- Escape and `sarea.sheet.hide()` hide the sheet and keep its editor; `sheet.show()` brings it
  back in front. `sarea.close()` removes it.
- A hidden sheet has no box, and a browser drops the scroll offsets of what is in it. `hide()`
  records them and `show()` puts them back.
- `sheet.height` and `sheet.bottomInset` can be set later; either places the sheet again.
- `findScreenArea` skips a hidden sheet. Every other area, hidden or not, is found as before.
- Under a fixed layout a sheet's borders cannot be moved, as no border can.
- The frame reads `SheetBG`, `SheetRadius` (8) and `SheetShadow`. Only the top corners are
  rounded.

### Closing with Back

With `cconst.backCloses` on (a start argument of a simple app, off by default), the browser's
Back closes the topmost open thing before it leaves the page. On Android that is the Back button
or gesture. The code is in `scripts/screen/back_stack.ts`.

- Every popup from `screen.popup` joins: slider panels, menus, pickers and an app's own. Back
  calls its `end()`. A sheet joins while it shows, and Back hides it.
- A tooltip does not join. Another popup that Back should leave alone calls `leaveBackStack()`.
- `pushBackEntry(close)` adds anything else. It returns the function to call when the thing closes
  another way.
- Each open thing is one entry in the page's history, marked in `history.state` beside the app's
  own data. Closing a thing some other way takes its entry out again.
- A popup area with a titlebar and a `draggablePopup` do not join.
- Back does nothing once after a reload with something open, since the entry outlives the page.

### Finding elements

- `screen.pickElement(x, y, args)` — hit-test the widget tree, popups
  first; used throughout for event routing.
- `screen.calcTabOrder()` — recompute keyboard tab order (queued via
  `screen.needsTabRecalc`). `regenTabOrder()` puts it off until 200 ms after the last change, and
  1 s after the first at most. Call `calcTabOrder()` yourself to have it at once.

## Debugging aids

`cconst.DEBUG` flags (`scripts/config/const.ts`):

- `screenborders` — draw the screen mesh with vert/half-edge overlays.
- `areaConstraintSolver` — log constraint-solve passes.
- `screenAreaPosSizeAccesses` — trace tile pos/size writes.
- `allBordersMovable` — let every border drag, ignoring locks.
- `areadocker` — log AreaDocker tab lifecycle.
