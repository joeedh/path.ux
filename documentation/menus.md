# Menus

Menus, dropdown boxes and the popup menu bar live in `scripts/menu/`,
re-exported from `pathux.js`. The folder's main files are `menu.ts` (the `Menu`
widget, a popup list of items), `dropbox.ts` (the `DropBox` button that opens
one), `wrangler.ts` (`MenuWrangler`, the singleton that routes keyboard and
pointer events to whichever menu is open), `menu_ops.ts` (`createMenu`,
`startMenu`, `openMenuPopup`), `template_row.ts` (`readTemplateRow`, which reads a
tool path row), `command_sheet.ts` (`CommandSheet`, the commands as a list for a finger)
and `menu_types.ts` (the template types).
`scripts/widgets/ui_menu.ts` remains as a deprecated re-export shim for old deep
imports.

<!-- toc -->

- [Menu templates](#menu-templates)
  - [Tool path strings](#tool-path-strings)
  - [Separators](#separators)
  - [Custom entries](#custom-entries)
  - [Submenus](#submenus)
  - [DOM callbacks](#dom-callbacks)
- [Putting a menu on screen](#putting-a-menu-on-screen)
  - [A menu bar button](#a-menu-bar-button)
  - [A context menu](#a-context-menu)
  - [An enum dropdown](#an-enum-dropdown)
- [Building a menu by hand](#building-a-menu-by-hand)
- [The application menu bar](#the-application-menu-bar)
- [The menu wrangler](#the-menu-wrangler)
- [Search mode](#search-mode)
- [A command sheet for a finger](#a-command-sheet-for-a-finger)
- [A marking menu](#a-marking-menu)
- [Tooltips](#tooltips)
- [Theming](#theming)
- [Which editors a menu offers](#which-editors-a-menu-offers)
- [Gotchas](#gotchas)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

## Menu templates

Most callers never touch `Menu` directly. They pass a `MenuTemplate` — an array
whose entries are each one of the forms below — to `Container.menu` or to
`createMenu(ctx, title, template)`.

### Tool path strings

A string entry is a tool path. `createMenu` resolves it through
`ctx.api.getToolDef`, takes the label and icon from the tool definition, looks up
the tool's hotkey through `ctx.api.getToolPathHotkey`, and runs
`ctx.api.execTool(ctx, toolpath)` when the entry is picked. An unresolvable path
becomes a `(tool path error)` row rather than a throw.

Two suffixes override what the tool definition says:

```js
"app.save()"; // label and hotkey from the tool
"app.save(forceDialog=true)|Save As"; // |  overrides the label
"app.open()|Open::Ctrl-O"; // :: overrides the hotkey string
```

The hotkey override is display text only; it does not create a key binding.

`readTemplateRow(ctx, item, hotkeyLookup?)` reads such a string the way `createMenu` does,
for code that shows the same commands in another form. It returns the bare `toolpath`, the
`label`, the `hotkey` text and the tool's definition as `def`, and throws for a path no
tool answers to. `hotkeyLookup(ctx, toolpath, def)` replaces the search for a hotkey the row
does not write.

### Separators

`Menu.SEP` (also exported as `SEP`) draws a horizontal rule.

### Custom entries

The object form is preferred:

```js
{
  name: "Reset View",
  callback: (id) => { view.reset() },
  hotkey: "Home",        // string or a HotKey instance
  icon: Icons.HOME,      // optional, -1 for none
  tooltip: "Frame the whole graph",
  id: "resetView",       // optional; an integer is allocated when omitted
}
```

An older positional array — `[name, callback, hotkey, icon, tooltip, id]` — is
still accepted. Prefer the object: skipping an optional slot in the array
silently shifts an argument into the wrong field.

The callback receives the entry's id.

### Submenus

A `Menu` instance placed in a template becomes a submenu row, labelled by its
`name` attribute. Build one with `Menu.menu(title)` from a parent menu, or with
`createMenu` and then `parent.addItem(sub)`.

A submenu built by `createMenu` keeps its own dispatch: its entries' callbacks are
filed on the submenu and keyed by that submenu's ids. Picking a submenu entry runs
that callback and then closes both menus. A submenu assembled by hand, with no
dispatch of its own, falls back to the parent's.

An open submenu extends its row's hit box with a safe triangle, so that a diagonal
move toward the submenu doesn't open whichever rows it crosses:

- The triangle runs from the pointer's last position on the submenu row to the
  two corners of the submenu's near edge.
- While the pointer stays inside it, other rows of the parent menu don't take the
  hover.
- A pointer that rests on a row inside the triangle for `cconst.menu_aim_delay`
  milliseconds (300 by default) gives that row the hover anyway.
- A pointer that leaves the triangle hovers rows normally again. Clicks and keyboard
  navigation are never held.
- Set `window.DEBUG.drawMenuTri = true` to draw the triangle over the screen.

### DOM callbacks

A function entry is called with a fresh `div` and must return an item — usually a
DOM element to use as the row's contents.

## Putting a menu on screen

### A menu bar button

`Container.menu(title, template)` adds a `DropBox` marked `simple`, which is the
flat, borderless form used in a menu bar. It returns the dropbox.

```js
container.menu("File", ["app.new()", Menu.SEP, "app.save()", "app.save(forceDialog=true)|Save As"]);
```

`Container.dynamicMenu` is an alias of `menu`.

Pass a function instead of an array to rebuild the template every time the button
is pressed:

```js
const dbox = container.menu("Add", []);
dbox.template = () => nodeTypes.map((t) => ({ name: t.uiName, callback: () => add(t) }));
```

### A context menu

Build the menu, then pop it up at the pointer:

```js
const menu = createMenu(this.ctx, "", [
  { name: "Delete", callback: () => this.deleteSelected(), icon: Icons.TINY_X },
]);
this.ctx.screen.popupMenu(menu, e.x, e.y);
```

`Screen.popupMenu(menu, x, y)` wraps `startMenu(menu, x, y, searchMenuMode,
safetyDelay)` and flushes layout so the menu is measured before it is shown.
`startMenu` closes any open menus first, so a second right-click replaces the
first menu rather than stacking on it.

Two knobs matter for pointer-driven menus. `menu.ignoreFirstClick = 2` swallows
the clicks the opening gesture itself produces (`FrameManager_mesh`'s border menu
opens on a double-click and sets this). `menu.closeOnMouseUp = false` keeps the
menu open when the button that opened it is released over a row, which is what a
right-click menu wants; leaving it `true` makes the menu behave like a
press-drag-release dropdown. The root menu's setting covers its submenus.

Also suppress the browser's own menu on the element that opens yours:

```js
elem.addEventListener("contextmenu", (e) => e.preventDefault());
```

### An enum dropdown

`Container.listenum(path, name?, enumDef?, defaultval?, callback?, iconmap?)`
returns a `DropBox` that builds its items from an `EnumProperty` — its
`enum` category gives the labels (`uiNames`), the icons (`icons`) and the tooltips
(`descriptions`).
Bound to a datapath, it writes the picked value back through `setPathValue`; with
`enumDef` and no path, it reports through the property and `on_select`.

`container.prop("some.enum.path")` reaches the same widget through the normal
property machinery.

Set `searchMenuMode = true` on a dropbox to open it as a filterable list.

`defaultval` sets the button's label as well as the value, so pass one whenever
the dropbox is not bound to a datapath — without it the button falls back to
`name`, and with neither it draws `(error)`. `""` and `0` are ordinary enum
values here and are applied like any other.

## Building a menu by hand

`createMenu` covers most cases. Build the widget directly when the items are not
known as data:

```js
const menu = newMenu("", this.ctx);
menu.checkInit();

menu.addItem("Plain row", "plain");
menu.addItemExtra("With icon", "fancy", "Ctrl-D", Icons.DUPLICATE, true, "Duplicate the node");
menu.seperator();
const sub = menu.menu("More");
sub.addItem("Nested", "nested");

menu.on_select = (id) => {
  console.log("picked", id);
};
startMenu(menu, x, y, false, 0);
```

- `addItem(item, id?, add?, tooltip?)` — `item` is a string, a DOM element or a
  `Menu`. The id defaults to the item itself.
- `addItemExtra(text, id, hotkey?, icon?, add?, tooltip?)` — the row form with an
  icon column and a right-aligned hotkey.
- `seperator()`, `menu(title)`, `close()`, `start()`, `startSearch()`.
- `on_select(id)` is the public callback. `_onselect(id)` is the internal one
  `createMenu` installs for template dispatch; both fire when both are set.
- `_onclose` runs when the menu closes for any reason.

`start()` is called for you by `startMenu` and by `DropBox`; call it directly only
when you are hosting the menu in a container of your own.

## The application menu bar

`Editor.registerAppMenu(fn)` — called on the `simple.Editor` base class, and only
there — installs the function that fills the menu bar:

```js
Editor.registerAppMenu((ctx, container, menuBarEditor) => {
  container.menu("File", ["app.new()", Menu.SEP, "app.save()"]);
  container.menu("Edit", ["app.undo()", "app.redo()"]);
});
```

`registerMenuBarEditor()` registers `MenuBarEditor`, the fixed-height area that
hosts that row. It is `AreaFlags.HIDDEN`, so it never appears in an editor list.
`flagRebuild()` rebuilds the row on the next update, which is how a menu whose
contents depend on application state is refreshed. Under Electron the bar hands
off to the native menu through `electron_api.initMenuBar` and shrinks itself to
one pixel.

## The menu wrangler

`menuWrangler` is a module-level singleton holding the stack of open menus. The
screen installs it once through `setWranglerScreen(screen)` (which calls
`startMenuEventWrangling`); the handlers are registered on `window` with
`capture: true`.

What it does:

- Arrow keys move the selection, Enter and Space pick, Escape closes. Left and
  Right move to the previous or next `DropBox` sibling, which is what makes a menu
  bar walkable from the keyboard.
- Hovering a different `simple` dropbox while a menu is open closes the current
  menu and opens that one.
- A pointer that leaves the menu schedules a close, `cconst.menu_close_time`
  milliseconds later, checked by a 150 ms timer.
- `endMenus()` closes the whole stack.

`cconst.menusCanPopupAbove` lets a dropbox in the lower half of the screen measure
its menu and reposition it above the button.

Set `window.DEBUG.menu = true` for the wrangler's push/pop/close tracing.

## Search mode

A menu with more than 15 items opens in search mode on its own, unless
`autoSearchMode` is set to `false`. Search mode adds a text box that filters rows
by substring, fixes the list at 300 pixels tall and scrolls it. `startSearch()`
enters it explicitly, and `DropBox.searchMenuMode` forces it for that dropbox.
A dropbox passes its own `autoSearchMode` (an attribute, `true` by default) to the
menu it opens. The header menus `container.menu` and `container.dynamicMenu`
build set it to `false`, so a menu bar never turns into a search box; the
argument-object form, `container.menu({ title, template, autoSearchMode: true })`,
is the only way to turn it back on for one of them.
`startFancy()` is a deprecated alias of `startSearch()`; the old `start_fancy()`
shim is removed.

## A command sheet for a finger

`CommandSheet` (`command-sheet-x`) shows the groups of an app's menus as one scrolling list,
for a phone, where a menu bar does not fit. It takes the same templates a menu takes, and it
sits in whatever popup or panel the app puts it in:

```js
const sheet = UIBase.constructElement("command-sheet-x", ctx);
sheet.describe = (toolpath) => ({ icon: Icons.SAVE, note: "Saves a copy to Downloads." });
sheet.pins = { list: () => settings.pins, toggle: (toolpath) => settings.togglePin(toolpath) };
sheet.setGroups([
  { name: "File", rows: ["app.new()", "app.open()|Open…", Menu.SEP, "app.save()"] },
  { name: "Edit", rows: ["app.undo()", "app.redo()"] },
]);
sheet.addEventListener("commandrun", () => popup.end());
popup.add(sheet);
```

- A tool path row becomes a command with its icon and label, at least 48 px high.
- Separators are left out. So is an entry that names no command, such as an object with a
  callback, and the sheet logs a warning for that one.
- A row follows its command's `canRun`. While that refuses, the reason stands under the name,
  and a press on the row runs nothing and shows the reason above the finger.
- `describe(toolpath)` adds an icon, a `note` shown under the name, and a `label` for the
  places with no group title, such as "Select All" for a Select group's "All". It is asked at
  every update, so a note may follow the model. A `description` replaces the tool's own as the
  row's help text, for two rows that run one tool with different arguments.
- `pins` gives each row a star. The sheet shows the pinned commands at the top and leaves
  keeping them to the app. Without `pins` there are no stars.
- The search field looks in the label, the note, the tool's name and its description. A chip
  for each group scrolls the list to it. `searchable = false` leaves out both, and the pinned
  commands on top, for a short list; its rows keep their stars.
- `commandrun` is a cancelable event sent just before a command runs, with
  `detail.toolpath`. An app closes its popup there.
- No hotkeys are shown.
- The look comes from the `commandsheet` style class.
- Each row carries the `StdUXMeta` tag a tool button carries. The stars and the chips run plain
  callbacks and carry none.

## A marking menu

`MarkingMenu` (`marking-menu-x`) puts a few commands in a fan around a button near the bottom
left of the screen, for a finger. A tap on the button still does what the button does, so the fan
is never the only way to a command.

```js
const menu = UIBase.createElement("marking-menu-x");
menu.slots = () => [
  { toolpath: "view.pan()", label: "Pan", icon: Icons.PAN, description: "Moves the picture." },
  { toolpath: "view.fit()", label: "Fit", icon: Icons.FIT, description: "Shows all of it." },
];
menu.attach(bar, button, () => openPicker());
// in bar.update()
menu.refresh();
```

- A press held for `HoldTime` (250 ms) or moved `MoveDistance` (12 px) opens the fan. Moving
  toward a slot marks it, and its description shows at the top of the screen. The release runs
  the marked command.
- A release on Cancel, around the button, or in no slot's direction runs nothing. Nor does
  Escape, or a touch the system takes away.
- `refresh` prepares the fan while it is closed, so opening it only makes it visible. While it is
  open nothing changes but the marked slot.
- The slots keep their places. One whose command refused at the last `refresh` is drawn dim and
  shows the reason. The command is asked again at the release, and a refusal then goes to the
  refusal reporter.
- The press is a `ToolOp`, `MarkingMenuOp`, with no undo step and `MarkingMenuHandler` as its handler. The command runs after it
  has ended, as an operation of its own.
- Call `detach()` when the button goes away.
- Each slot carries the `StdUXMeta` tag a tool button carries. The look comes from the
  `markingmenu` style class.

## Tooltips

Every row should say what it does. Ordinary rows take their tooltip through the
`tooltip` argument of `addItem`/`addItemExtra`, or the `tooltip` field of a
template entry. A submenu is added as the menu itself, so there is no argument to
pass: set `submenu.tooltip` and the parent uses it for the row it draws.

Tool path entries take no tooltip. Fix the tool's own `description` instead.

## Theming

The `menu` style class carries the keys `MenuBG`, `MenuHighlight`, `MenuText` (a
`CSSFont`, whose `color` also sets the item text), `MenuSpacing` (vertical padding
per item), `MenuSeparator` (an object of CSS declarations), `item-radius`,
`box-shadow`, and the usual `border-*`, `padding-*` and `border-radius` keys.
A row's right-aligned hotkey takes its font from `HotkeyText` and its color from
`HotkeyTextColor`, which `addItemExtra` applies separately from the font. `DropBox`
uses the `dropbox` class and additionally reads `dropTextBG` and `BoxDepressed`.

## Which editors a menu offers

`setAreaMenuFilter(filter)` narrows the editor list that the pane switcher and the
docker's add menu build from the area registry. It is application policy rather
than a property of an editor class — `AreaFlags.HIDDEN` is the per-class answer.
See `scripts/screen/area_base.ts`.

## Gotchas

- A menu widget needs `ctx` before it is started. `createMenu` sets it, and
  `newMenu(title, ctx?)` creates a named, unstarted `menu-x` with it set; a
  hand-built menu still needs `_init()`.
- Ids are not namespaced across a menu and its submenus. `createMenu` allocates
  integers from zero per menu, so supply explicit ids when a single `on_select`
  handles several menus.
- `Container.menu` keeps the template on the dropbox and builds the `Menu` on each
  press. Mutating the array after the fact is therefore visible on the next press.
- Menus are popups on the screen, not children of the widget that opened them.
  They do not inherit that widget's style class.
- An open menu consumes the keys it acts on — the arrows, Enter, Space and Escape
  — in the wrangler's window-level capture handler. Anything the menu does not act
  on still reaches the application's own keymap. This is what lets a dropbox live
  inside a `Screen.popup` without Escape closing the popup as well as the menu.
