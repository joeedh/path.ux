[x]: the 'replace' popup menu should not popup in a mode where
pointer up closes the menu.
[x]: default values for sockets should be editable right next to the node
sockets they belong to, as is the case with most node editors.
[x]: holding shift and dragging a node should drag all selected nodes, if
the node is already selected it should not deselected if it dragged.
[x]: you should be able to select node edges.
[x]: value sockets in the node editor in the example app
constantly flash between 0 and the real value.
[x]: the height of nodes occasionally grows 2x then snaps back
[x]: add a delete hotkey in the node editor binding to the delete
node toolop.
[x]: split scripts/core/ui_base.ts into scripts/core/base/, per
documentation/plans/ui-base-split-plan.md.
[ ]: thread the Container DataPrefix type parameter through the child
containers (RowFrame, ColumnFrame, PanelFrame, TwoColumnFrame,
TableFrame) so con.row().prop(...) keeps strict valid-datapath
checking instead of dropping to suffix matching. See CLAUDE.md
"Data-path prefixes".
[x]: resynchronize setPathValueUndo with the async toolstack
(regression from 336424c), per documentation/plans/toolsys-tasks.md
task 0.
[x]: fold DataPathSetOp writes onto the toolstack (foldOrExec), per
documentation/plans/datapath-set-fold.md.
[x]: bind tool defaults per DataAPI instead of per process, per
documentation/plans/per-api-structs.md (task 2). Landed narrowed, as the
plan recommended: the registry follows its built APIs and the
useGlobalRegistry opt-out got real per-api storage, rather than
_map_structs going per-api.
[x]: move ToolClasses/ToolPaths/MacroClasses onto a ToolRegistry with the
module globals as its default instance, per
documentation/plans/tool-registry.md (task 3).
[x]: give ModelInterface an ordered list of registries plus a merged
toolpath table, move the tool-defaults binding onto the api, and pin and
document the macro defaults policy, per
documentation/plans/per-api-tool-tables.md.
[x]: give menu items a disabled state and let ToolOp.canRun return a refusal
sentence, per documentation/plans/menu-item-disabling.md.
[x]: rich text editing over a document provider (beforeinput, DocEditOp,
per-document toolstacks), per documentation/plans/rich-text-provider.md and
its tasklist rich-text-provider-tasks.md. IME is a follow-up plan, written as
the tasklist's last task.
[x]: accept IME and dead-key composition in rich-text-x, per
documentation/plans/rich-text-ime.md (four stages). All four done: the editor
accepts composition on desktop and Android (Samsung Keyboard recorded), and
stage 4 needed no code. Gboard and macOS remain unrecorded but are expected to
work; their manual steps stay in documentation/richtext.md.
[x]: remove the docs system (simple_docsys, servers/rpc.js, DocsBrowser and
the pathux_with_docbrowser bundle, the example docs pane, both lib/tinymce
trees, and the marked/parse5/diff dependencies), per
documentation/plans/rich-text-provider-tasks.md task 3.
[x]: rich text provider protocol for the markdown work (stage 1 of
documentation/plans/rich-text-markdown.md): custom ops, the editor bridge,
provider toolbars, readOnly, viewState, session.dispatch and typed change
notification.
[x]: markdown model, parse and serialize (stage 2 of the same plan):
`richtext/markdown.ts` with the mdast chain as the library's first runtime
dependencies, the HTML table and sanitizer, and a fixture corpus that round
trips.
[x]: the markdown provider (stage 3 of the same plan): `MarkdownProvider`
and the block renderer behind `richtext/markdown.ts`, the `markdown` format
registered on `RichTextArea`, rich text theme keys, a bare Markdown tab in
the example, and the markdown Playwright spec in Chromium and Firefox.
[x]: the markdown toolbar and inline editors (stage 4 of the same plan):
`buildToolbar` with the kind dropdown, mark, list and Link buttons, the
`link-popup-x` link editor, `md-image-x` with its modal resize and move ops,
their theme keys, the Playwright tests and screenshots, and the Electron
pass.
[x]: markdown binding, example and docs (stage 5 of the same plan):
`RichTextArea.format` from the property's `richTextFormat`, the example's
Markdown tab with its outline, Read-only toggle, Save and status line, and
the rich text doc's Render-only, Link clicks and Markdown sections.
[x]: markdown follow-ups (stage 6 of the same plan): typing shortcuts for
headings, lists, quotes and fences, the `[[` completion hook with
`insertWikilink`, and `text/html` paste through the parser's HTML rules.
[x]: markdown syntax reference (stage 7 of the same plan, its last):
`documentation/markdown_syntax.md`, one section per construct with what
comes back out and what is dropped, every fence checked by
`tests/richtext/markdownSyntax.test.ts`.
[ ]: markdown serializer warts the syntax reference records: `<br>` before a
newline comes back as a backslash and an empty line, and a thematic break as
the first block is written as `---`, which the next parse reads as front
matter.
[ ]: better wrappers around the web file system APIs, to cover what
simple_docsys did for locally served, Electron and NW.js apps. Unrelated to
the rich text work; noted here so it is not lost when simple_docsys goes.
[ ]: property and tool system rewrite, five plans in order; see
documentation/plans/property-system-tasks.md.
[x]: add a Playwright regression test for VectorPanel's first datapath
delivery: bind a vec3 with decimalPlaces(3) and assert the slider text
without editing it (see PR #16). Landed as a happy-dom vitest test,
tests/vectorpanel_first_delivery.test.ts, since no browser was needed.
[ ]: handle widgets that replace a hooked method after construction
(`this.update = ...`, `this.setCSS = ...`, or a class field). It replaces the
aspect wrapper, so hooks added earlier stop firing and clearAspectCallbacks
throws on the plain function. At least have clearAspectCallbacks skip methods
without `__aspect`, and add a class-field test to tests/aspect.test.ts (see the
review of PR #21). Nothing in path.ux is known to do this or to call
clearAspectCallbacks.
[ ]: removing a widget only clears its own path watches. The watches of widgets
inside it stay live until they're collected (`dom.remove` clears one element,
and `init.ondestroy` doesn't touch watches). The rows of a node frame are such
widgets. Found by the pressure test in
documentation/plans/node-editor-large-graphs.md.
[ ]: `ToolOpDelegate.check` accepts `addNode` and `replaceNode` to `GroupInputNode`
and `GroupOutputNode`, which adds a proxy that no definition uses. The menus
don't offer these types. Found by the pressure test in
documentation/plans/node-menu-hooks.md.
[ ]: `ScreenArea.loadData` restores a saved `_sarea_id` without moving the id
generator, as `Area` did with `_area_id` before 2026-12-05. A screen area made
after a file is opened can get an id a loaded one holds. Found by the review of
stage 4 of the paint app.
[ ]: scripts/screen/ScreenArea.ts is 49 KB, over the 35 KB rule. Split it.
[x]: scripts/path-controller/controller/controller.ts is 56 KB, over the 35 KB rule, and was
54 KB before the curve editor plan added the resolver's step into a property's struct.
Split it.
[ ]: A path ending in `list.length` gives the `length` field of the list object. The list's
own `getLength` runs and its answer is dropped, so a list over a `Set` or a linked list
resolves to `undefined`. See `lengthPath` in
scripts/path-controller/controller/path_resolver.ts.
[ ]: scripts/path-controller/util/vectormath.ts is 87 KB, over the 35 KB rule. It was exempt
as generated code until its generator was deleted. Split it by class.
[ ]: `UXToolMeta.identity()` reads `toolPath`, which on a `container.tool` button
is the class's path. Two buttons that differ only in their arguments (Move Up and
Move Down) share a `widgetSegment`. Reading `fullPath` would change existing
`widgetPath`s, so it needs a migration. See documentation/meta_tags.md.
[ ]: create an archiver sytem to archive old plans, it should extract
relevent info into documentation files (creating new ones if necassary);
the idea is to avoid context rot.
[ ]: review the paint app's `typedOnEnter` workaround (paint/editors/typed_number.ts) now
that number fields read `realtime` when called and the inner text box no longer writes each
key (J63, documentation/plans/2026-12-13-widget-undo-runs.md). Remove what the library now
covers.
[ ]: arrow keys scroll the editor under the pointer through the keymap: an `editor.scroll` ToolOp
(no undo) that an editor binds to Up and Down, like the wheel scrolling what is under the
pointer. A focused text box keeps the keys, as `checkForTextBox` already ensures. The paint
app holds the arrows back over Properties until then (J60). Before building:

- fix J65 (focus stays in a number field after a canvas press), or the keys stay swallowed.
  Done: a press outside a bound text box now ends its edit (J65,
  documentation/plans/2026-12-15-owner-decisions-j23-j24-j55-j65-j70.md);
- check which focusable widgets in Properties handle arrows themselves;
- decide whether the op lives in the library or in paint.

[x]: scripts/widgets/ui_colorpicker2.ts is 46.5 KB, over the 35 KB rule. It was 44.4 KB before the
read-only colour fix (documentation/plans/2026-12-15-owner-decisions-j23-j24-j55-j65-j70.md). Split
it.
[x]: playwright/paint/canvas_in_use.spec.ts:62 ("a closed canvas in use…") is flaky: it failed 3 of
8 runs on master on 2026-12-15, expecting area 1 and getting 11 at line 77. Find why.
[x]: scripts/widgets/ui_numsliders.ts is 64 KB, over the 35 KB rule. It was 58 KB before PR #29
(mounted models) added to it. Split it.
[x]: stage 5.7 of documentation/plans/2026-12-17-paint-app-stage-5.md, the tab
widget on touch, is not done.
[x]: the tab bar's stroke `lineWidth` (`TabStrokeWidth`) is in device pixels, unscaled by
dpi. Scaling it changes the desktop at a ratio of 1.25, so it waits for an owner decision
(stage 5.7 of documentation/plans/2026-12-17-paint-app-stage-5.md).
[x]: scripts/widgets/ui_tabs.ts is about 77 KB, past the 35 KB limit. Split it: TabBar,
TabContainer, TabItem and ModalTabMove each into a module of their own, beside tab_theme.ts and
tab_touch.ts.
[x]: paint: drag one corner of a vector shape, in both shells. Today the select tool only moves a
whole shape, and the active shape's corner squares are drawn but cannot be grabbed. It needs:

- an undoable modal ToolOp that moves one corner, with Escape putting the shape back, like
  `PickDragOp` in paint/ops/shape_gestures.ts;
- a hit test so that a press near a corner of the selected shape takes the corner before the
  body, with a target sized for a finger on touch (the drawn handle, `HandleSize`, is 6 px);
- a help picker hint and tests in both shells.

[x]: paint: design a visual explainer for the help picker, shown when someone turns it on. Nothing
on the screen says what to do next: hold a finger on a control to read about it, lift to try
another, tap an empty place to stop. Cover both shells, and say when it stops appearing for
someone who knows the picker.
[ ]: playwright/paint/typed_values.spec.ts logs "pop_ctx_area called in error" and fails a drag
test, now and then, while the paint specs are recorded on a busy machine. It happened in three
recording runs of stage 7 and in none of 52 runs alone. Find why (documentation/debugging_touch.md).
[x]: paint: the settings in the phone's Properties sheet are 256 px wide in a sheet 377 px wide, and
the brush's Name box draws two borders. Look at the desktop's Properties editor too.
[ ]: paint: on the desktop the help picker shows a command's key twice, as "Hotkey: Ctrl+Z" and
"Shortcut: Ctrl+Z", since a button's description ends in its key and scripts/screen/tooltip_viewer.ts
(`helpText`) adds it again.
[ ]: the falloff curve's row of templates (226 px) and its row with Reset and Degree (264 px) do not
wrap, so they are cut in a desktop Properties pane narrower than 280 px. The rows are built in
scripts/widgets/curve1d/bspline_editor.ts, so letting them wrap changes the library.
[ ]: paint: no rule reads the size of a list row's toggles or of a panel's title, since neither is a
node of the UX model (N9, documentation/plans/2026-12-20-paint-stage-7-unsaid.md).
[ ]: `Menu` puts the reason for a refusal on a command's row, and no help text on a row that can run.
paint writes the help itself (paint/editors/phone/sheets.ts). Decide whether the library should.
[ ]: documentation/plans/2026-12-04-paint-app-implementation.md is over the 35 KB rule. Split it.
[ ]: paint: `withAttemptWrites` in paint/uxmodel/declarations.ts adds `doc.unsaved` to the tools in
`NOT_EDITS` (paint/core/toolstack.ts:57), which never mark the picture unsaved, so `help.pick` and
`paint.export_png` appear in `writes_unseen`. Both are left out of the mark by name, in that set;
neither has the view marker `ViewOp.changesOnlyTheView`, which keeps the view commands out. Leave
`doc.unsaved` off the tools in `NOT_EDITS`. Check whether `lastRefusal` should stay on them: the
function's comment says every attempt clears the refusal. Agreed by the owner on 2026-12-21 as a
change of its own (task K12 in documentation/plans/ux-model-lint-tasklist-stage7.md).
[ ]: the typed `updateFrom<T>()` catalog has no app to check it against. tsconfig.structcatalog.json
checked it against example/, and was deleted on 2026-12-21: paint's factory (paint/core/api_define.ts)
maps no struct itself, so gen-datapaths.mjs writes no struct-catalog.ts for it. Bring the check back
with an app whose api-define module maps its own structs.
[ ]: documentation/GettingStarted.md tells consumers to run
node_modules/path.ux/buildtools/gen-datapaths.mjs, but buildtools/build_package_new.sh ships only
buildtools/eslint-rules, so that path is missing from the published package. Ship the generator (and
the modules it imports) or change the instructions.
[ ]: buildtools/build_package_new.sh copies all of dist/ into the package, so a local build ships
paint's app bundle in dist/paint/. Exclude app bundles from the package.
[x]: write a showcase app from scratch to replace what `example/` showed before paint replaced it: the
node editor, asset gallery, rich text with forms and markdown, theme editor, dock panels, xmlpage and
JSX pages, event graph, log editor and workspace editor. Do not copy `example/`'s code (owner,
2026-12-21). Plan: documentation/plans/2026-12-27-showcase-app.md. All stages are done, and the app has nine sections. The event graph, log editor and workspace editor
became the Dependencies and Tool Log sections, and the workspace is the area and dock-panel layout.
[ ]: `UIBase.dependsOn` follows only some widget-originated edits. The showcase's Dependencies section
found this on 2026-12-27. A source widget flags its `value` socket from `pathSocketUpdate`, which
`setPathValue` calls, so a checkbox click propagates. A change through `api.setValue` does not
propagate, and neither does a value typed into a numeric slider, so the dependent never runs. The
first state does not propagate either, so an app calls `source.flagPropSocketUpdate("value")` once the
source has read its datapath. The `srcCallback` argument never runs, because `dependsOn` registers it
on the source socket and nothing calls that socket's setter. `dstCallback` is accepted and dropped.
Decide whether the watcher protocol should flag the socket from `updateFromPath`, and fix or remove
the two callbacks.
[ ]: documentation/richtext.md and markdown_syntax.md tell a consumer to import
`path.ux/scripts/widgets/richtext/markdown`. TypeScript resolves that through the `./*` export only with a
`.ts` suffix, so the instruction fails a typecheck as written. Name the suffix, or add a `./richtext/markdown`
entry to the exports map.
[ ]: `migration.mjs plan` prints only how many times each file of an app matches. Print the line numbers and
the search that matched, so that an app's updater does not have to search again. It also prints "None
described" under New names when a record describes them.
[ ]: uxmodel: add a `bin` entry once path.ux is npm-installed. Node does not strip types under node_modules, so
a `bin` that points at buildtools/uxmodel/main.ts fails there. Part of the plan for npm-installed consumers.
[ ]: uxmodel: `--traces` and the touch gate for consumers. The runner and the harness have the parts, and the
consumer config has no fields for them.
[ ]: uxmodel: give paint a `reader` and a `rules` module so `export` and `check` run on it. Its rules live in
its specs today, so a `check` there would run the house rules only.
[x]: the refactor sweep (bugs, path-controller alone, the path resolver, drags, splits, import cycles and dead
code), per documentation/plans/2027-01-01-refactor-sweep.md.
[ ]: remove the exports of scripts/path-controller/util/util.ts marked `@deprecated`, under a migration record.
