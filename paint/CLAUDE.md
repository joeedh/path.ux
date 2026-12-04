# paint

A paint application built on path.ux. It is written from scratch, and the owner expects it to replace the `example/` app in time.

The root `CLAUDE.md` applies here as well. This file adds to it, and wins where the two disagree.

## The plan

- The work follows [the implementation plan](../documentation/plans/2026-12-04-paint-app-implementation.md) and [the design](../documentation/plans/2026-12-04-paint-app-design.md). Mark the status of each task and milestone in the plan as the work goes.
- [Notes on the library](../documentation/plans/2026-12-04-paint-app-library-notes.md) save a first reading of path.ux. Check a fact there against the source before a design depends on it, and correct the notes when one is wrong.

## What not to read while the desktop app is written

- `example/` and `simple_example/`. The app must not inherit their habits.
  - The root `CLAUDE.md` points at `example/theme.ts` and `example/core/app.ts` as working examples. Those pointers do not apply here. Use documentation/theming.md and the library source.
  - Running the `example/` build and typecheck is fine.
- `scripts/uxmodel/` and `tests/uxmodel/`.
- `documentation/research/`, all of it.
- In `documentation/plans/`:
  - every file whose name contains `ux-model`
  - `2026-12-04-paint-app-integration.md`
  - `2026-12-03-interaction-behaviour-model.md`
  - `meta-tag-system.md`
- `resume.md` at the root of the main checkout.

Everything after the first entry belongs to separate work that the owner wants kept apart from this app while it is written. Nothing in it is needed to build the app.

- If a build, a typecheck or a test fails inside one of these folders after a library change, report the error and stop. Do not open the source to repair it.
- A brief written for a subagent repeats this list.
- Claude's settings in the worktree, `.claude/settings.json`, refuse reads of these paths. A refusal is expected. Do not reach the same file another way, and do not edit or commit that settings file.
- The rest of `documentation/` is the library's own documentation and is fine to read.

## Commands

```bash
pnpm run build                               # the library and both apps
pnpm nwjs --app=paint --port=9333            # run in NW.js with CDP on that port
pnpm electron --app=paint --port=9333        # run in Electron
pnpm cdp --port=9333 eval "document.title"   # drive the running app
pnpm serv 5050                               # then open /paint/index.html
pnpm run typecheck                           # the library, example/ and paint/
pnpm exec vitest run tests/paint             # the app's unit tests alone
pnpm run test                                # every unit test
pnpm exec playwright test playwright/paint   # the app's browser tests
pnpm run gen:paths:paint                     # after a change to the data API
pnpm run lint:eslint:check
```

The `--app` flag, the `paint` part of `typecheck` and `gen:paths:paint` exist once stage 2 of the plan is done.

## Rules for the app's code

1. Every command is a ToolOp with a toolpath, undo and redo included.
2. A hotkey binds a toolpath string, never a function. A toolpath string that a keymap and a menu both use is one constant.
3. A drag is a modal ToolOp. It previews, commits on release, and restores on Escape or a system cancel. No editor or widget tracks a drag with its own flags and listeners.
4. Every command states when it cannot run: `canRun` returns a `Refusal` with a reason a person can read, and `exec` checks again.
5. Every piece of state that a command or a `canRun` reads is reachable by datapath.
6. Every write to a selection goes through one setter: `doc.setSelection` for shapes and `doc.setActiveLayer` for layers.
7. The shape selection has a select-all command and a select-none command.
8. Hover and press resolve their target through one function, the canvas editor's `pick`.
9. Nothing under `model/` or `brush/` touches the DOM. Code under `ops/` reaches the DOM only through `core/clipboard.ts` and the export function in `render/`.
10. Import the library as `"path.ux"`. A deep import into `scripts/` means the entry point is missing something, and that is a library fault.

## Undo

- An op holds ids, never references to layers or shapes still in the document. It may keep an object it removed from the document, as `layer.delete` does, since that object is its undo data.
- An op records the ids it acted on and undoes from that record.
- An op that makes a layer or a shape keeps the ids it made, and a redo uses them again.
- A widget that edits a layer or a shape binds to the path with the id in it, such as `doc.layers[7].opacity`, and never to a path through the active item.
- Datapaths under `tools` and `canvas` carry `.noUndo()`.

## The library

- A fault or a gap in path.ux is fixed in path.ux, in its own commit, and listed in section 9 of the plan. The app does not work around it.
- `scripts/path-controller` is a submodule. Commit there on a branch named like the parent's branch, and never move its default branch.
- Ask the owner before a library fix that changes behaviour other apps may rely on.

## Look

- The visual direction is recorded in [documentation/design.md](documentation/design.md). Read it before changing how anything looks.
- Colours, sizes and fonts live in `core/theme.ts`, in path.ux's theme system. The app's own widgets read them with `getDefault`. A colour or a size written straight into a widget is a fault.
- Use the skill `frontend-design:frontend-design` for visual design work.
- The app loads nothing from the network.

## Folders

- `core/` holds the app state, the context, the data API, the default layout, the theme, the icons and the clipboard module.
- `model/` holds the document, layers, shapes, tool settings and brushes.
- `brush/` holds the brush engine and the undo tiles.
- `ops/` holds the commands and the list of them.
- `toolmodes/` holds the tool mode layer.
- `render/` holds everything that draws.
- `editors/` holds the four editors.
- `artifacts/` is ignored by git.
