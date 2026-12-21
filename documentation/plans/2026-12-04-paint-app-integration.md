# Paint app: the next integration test for the UX model

Status: **rough high-level plan, pressure-tested once. Stages 0 to 3 are done.** Date: 2026-12-04. Owner's direction of the same date.
Related: [the UX model language plan](2026-12-03-ux-model-language.md), [the master task list](ux-model-lint-tasklist.md), [the prototype run](2026-12-03-ux-model-prototype.md), [the smartphone UX report](../research/smartphone-productivity-ux.md).

This plan is deliberately rough. Nothing below fixes an API or a file layout. Stage 1 wrote the detailed documents for the desktop app, and the agent that builds the app reads those and not this file:

- [the implementation plan](2026-12-04-paint-app-implementation.md), with the working arrangement, the tasks and the milestones
- [the design](2026-12-04-paint-app-design.md), its section 4
- [notes on the library](2026-12-04-paint-app-library-notes.md)
- `paint/CLAUDE.md`

## Purpose

- Build a real path.ux application that is large enough to test the UX model on: a simple paint app on a canvas.
- **What is being tested is whether the system is useful as a tool during frontend development** (owner, 2026-12-04).
- **The order of work** (decided): make the UX, review the UX, make the lint rules, fix the UX. The other order would be to predict the rules, make the UX and then refine the rules, and it would tell less about how the rules serve an app that already exists.
- Then give it a mobile shell, and write mobile linting rules for it in the UX model.
- The app replaces the first real slice that the task list proposed (group C). That proposal was one small editor written for the purpose. The owner wants something more substantial.
- The app is expected to replace the `example/` app in time. It is written from scratch, and nobody who writes or plans it reads `example/`.

## What the app is

A sketch for stage 1 to refine.

- **A document** with a size and an ordered list of layers. A raster layer holds pixels. A vector layer holds shapes.
- **Raster brushes.** A draw brush and a blur brush. Each has a radius, a spacing and a falloff curve, and the draw brush has a colour.
- **Vector shapes.** Rectangles, ellipses and lines, with a fill and a stroke. Shapes can be selected, moved and deleted.
- **Tool modes.** A paint mode holds the brushes and a shape mode holds the shape tools. path.ux has no toolmode layer of its own, so the app writes one.
- **Files.** Save and load in binary nstructjs form, through the platform's file dialogs.
- **Undo.** Every command that changes the document can be undone and redone, strokes included.

### Editors

The app has four Area editor types (decided by the owner, 2026-12-04).

| Editor     | Holds                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------- |
| Main menu  | File, Edit, Select, Layer and View menus, built from menu templates                             |
| Canvas     | The work surface: painting, shapes, pan and zoom, and a header with the tool mode and its tools |
| Properties | A Tool tab that follows the mode (brush settings, or shape settings) and a Document tab         |
| Layers     | The list of layers and of the shapes in a vector layer                                          |

- **The Properties editor** tests widgets bound to datapaths (sliders, an enum, a colour button and the curve widget for falloff) and the tab widget, which the owner expects still has theming bugs.
- **The Layers editor** is a second view of the selection. It shows the selected shapes that the canvas also shows, so two editors of different types share one selection.
- The library has no list widget that can show a selection of several items. `ListBox` selects one item and `TreeView` selects none, so the Layers editor needs a new widget or an extended one.

## What it tests in the UX model

The app has to contain each feature in the left column. Stage 1 makes sure it does. The checks themselves are written in the detailed plan for stage 4.

| In the app                                                               | What it tests                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Menus built from data templates                                          | Reading menu rows without opening the menu (review finding R1, task B6)        |
| A brush that is remembered when the paint mode is left and entered again | A contract over time, stated in the language (R2, task B1)                     |
| Raster and vector layers as two kinds under one parent kind              | Sub-kinds that the solver has to know are disjoint (R3, task B4)               |
| Two canvas editors on one document, made by splitting an area            | Instances of one editor (R4, task B7)                                          |
| Paste, whose `canRun` asks the system clipboard and answers later        | Trace boundaries with asynchronous work (R5)                                   |
| A stroke as a modal ToolOp that Escape cancels                           | A machine table run by a real ToolOp, and a cancel that restores (3.6)         |
| A stroke that marks the canvas on the press                              | The rule that a press alone changes nothing (3.5, `quiet-press`)               |
| Paint mode and shape mode, each with keys and pointer handling           | A mode that contributes a keymap and a machine (3.6, question 15)              |
| Hotkeys in an editor, on the screen, and the area's `on_keydown`         | The key order on a real host (task C16)                                        |
| Shapes selected on the canvas and in the Layers editor                   | `Selection` claimed by two editors, and by more than one kind (3.7)            |
| Brush settings bound to datapaths                                        | State terms bound to datapaths, and change notification (questions 4 and 13)   |
| A command on a button, a menu row and a hotkey                           | An action id on `HotKey`, and buttons that disable from `canRun` (question 12) |
| Tools that are drawn only in their own mode                              | A control that is absent, as against one that is disabled (task B11)           |
| The canvas's own pointer listeners                                       | A lint for raw listeners in application code (task C15)                        |
| Shapes on the canvas as press targets                                    | Targets that are not nodes, and measured sizes (question 20)                   |
| The mobile shell                                                         | Input profiles and a rule set moved to touch, on a real app (3.8)              |

Three rows need care, and the pressure test of this plan found each.

- **The press rule sees only declared state.** Pixels are not declared state. The rule can only judge a stroke if the app declares something that changes with the pixels, such as a revision number on each layer.
- **A modal ToolOp starts on the press.** path.ux's own rule for gestures spawns the op on pointerdown. If the model describes that op as a command the press row runs, every correct gesture breaks the press rule. If it describes the op as the machine itself, none does. The detailed plan for stage 4 has to say which, and whether the rule changes.
- **Rows that cite a task in group B depend on it.** B1, B4, B6 and B7 are experiments on the mock. They do not need the app, so they can run beside stage 3, and stage 4 needs them finished.

## Constraints on how it is built

- **An agent implements the app**, using the frontend design skill. It runs in a session on Opus at high effort that the owner launches in the builder's worktree (decided).
  - The first choice was the session `pathux-paint-1`, launched in the main checkout. It stood down on 2026-12-04, before any work, because the deny rules below did not load there.
  - The skill is listed as `frontend-design:frontend-design`. `pathux-paint-1` confirmed it on 2026-12-04.
- **The app's folder has its own CLAUDE.md.** Proposed contents:
  - Do not read `example/`. The root CLAUDE.md points at `example/theme.ts` and `example/core/app.ts` as working examples, and the app's file says that those pointers do not apply here.
  - Use path.ux the way a consumer does, through its public entry point.
  - The build, run and test commands for the app.
  - The rules under "Kept describable" below.
  - Where the app records its design decisions.
- **The app's author does not see the UX model during stage 3** (decided).
  - The prototype's mock apps were written for the language, and that is a stated limit of its evidence (12.3).
  - The implementing agent does not read scripts/uxmodel, tests/uxmodel, documentation/research, this file, the plan files whose names contain `ux-model`, or the two plans on the interaction model and the meta tag system. The app's CLAUDE.md lists them.
  - **What the ban cannot cover.** Commit messages on `master` name the UX model and call the app an integration test, and a full test run prints the names of the tests under tests/uxmodel. The contents stay unread, and the names are accepted as known.
  - **Deny rules enforce the ban** (decided). They are in `.claude/settings.json` in the builder's worktree. The file is untracked and is not committed.
    - The builder's session is launched in the worktree. A session keeps the project settings of the folder it was launched in, and a move with EnterWorktree did not load the worktree's settings when it was tried. A session launched in the worktree had a banned read refused.
    - The rules name the banned paths in the worktree and in the main checkout, and the whole of the prototype's worktree.
    - A Read rule also stops Grep, Glob, Edit and Write on those paths, and `cat` and similar commands in Bash.
    - It does not stop a recursive search from a shell, or a script that opens the file itself. Claude's documentation does not say whether it covers PowerShell. The wording in `paint/CLAUDE.md` covers those cases.
    - The file also turns on the plugin that holds the frontend design skill, since the main checkout's settings stop applying after the move.
  - It works from an implementation plan written in plain path.ux terms. That plan lists the app's features and does not say what each one tests.
  - From stage 4 on, whoever works on the app sees the model.
  - Stage 4 will probably change parts of the app. Each such change is recorded as a finding.
- **Kept describable.** The app follows a short list of rules that come from path.ux's own conventions and from what the grounding pass found missing in NodeEditor (11.4). None of them needs the UX model.
  - Every command is a ToolOp with a toolpath. Undo and redo are included, and the library binds them to closures today.
  - A hotkey binds a toolpath and never a closure.
  - A drag is a modal ToolOp. It previews, commits through an undoable op on release, and restores on Escape.
  - Every piece of state that a command or a `canRun` reads is reachable by datapath. That covers the document, the tool mode, the active tool and brush, and the view state of each canvas instance.
  - Every write to a selection goes through one setter.
  - Each selection has a select-all command and a select-none command.
  - Hover and press resolve their target through one function.
- **Library faults are fixed in the library.** A bug or a gap found in path.ux is recorded and fixed in path.ux in its own commit. The app does not work around it.
- **A source file stays under 35 KB**, as the repository's rule asks.

## What path.ux has, and what is missing

Read from the library on 2026-12-04, without opening `example/`, and checked again by the pressure test.

Already there:

- **An app framework** in scripts/simple: `AppState` with `saveFile`, `loadFile` and `start`, an `Editor` base class, `MenuBarEditor`, and the `app.new`, `app.save` and `app.open` ToolOps.
- **Binary nstructjs files.** scripts/simple/file.ts writes a header, the schema and the objects with `nstructjs.writeObject`, and reads them back against the embedded schema.
- **File dialogs** for the web, NW.js and Electron in scripts/platforms.
- **Menu templates** as data: toolpath strings, separators, entries and submenus (documentation/menus.md).
- **Modal ToolOps**, with two reference gestures in the library.
- **The widgets a brush panel needs:** `curve1d`, `colorbutton`, `slider`, `listenum`, `toolPanel`.
- **Theme keys with a `_mobile` form**, and a size multiplier for mobile.
- **Locks for one area:** `borderLock`, the flags `NO_SWITCHER`, `NO_HEADER_CONTEXT_MENU` and `NO_COLLAPSE`, and `areaDragToolEnabled`.
- **Two switches for the whole app:** `closableAreaTabs` and `setAreaMenuFilter`.

Faults and gaps in the library that the app will meet. Each is library work.

- **Saving goes through a plain array with one element for each byte.** scripts/simple/file.ts packs into a `number[]`. nstructjs has an `arraybuffer` field type and a `BinWriter`, and `file.ts` uses neither. A document with pixel layers needs both.
- **`app.save` relies on a global** `_appstate` and passes no objects, so the app has to set the global and override `saveFile`.
- **The web file dialogs look broken.** The pressure test reported three faults in scripts/platforms/web/web_api.ts: the fallback save path passes the wrong value as the file's contents, the open dialog has no fallback where `showOpenFilePicker` is missing, and a cancelled picker leaves its promise unsettled. Stage 1 confirms each. Until they are fixed the app cannot save or open on the web outside Chromium, or in a phone's browser.
- **Undo and redo have no toolpath.** `SimpleScreen` binds Ctrl+Z to a closure. An Edit menu row, a toolbar button and a touch route all need a command.
- **The undo stack's memory limit is off by default,** it counts only what an op reports, and redo runs the op again.
- **Touch is mapped onto mouse handlers** during a modal. The claim that a cancelled touch commits a stroke was wrong: a ToolOp started from a press runs in pointer mode and hears `pointercancel`. The real fault was a modal with no cancel handler, which stayed up so that the next input committed. The touch-cancel plan (2026-12-17-touch-cancel.md) fixed that, and a `touchcancel` is no longer mapped onto mouse-up. The desktop app leaves touch out of scope.
- **During a modal the library takes every `touchstart` on the window** and prevents its default. A second finger cannot start a pinch.
- **Context reaches only the last-used instance** of an editor type. Two canvases on one document need more than that. The desktop app accepts this as a limit: a view command from the main menu reaches the canvas the pointer was over last. Stage 4 decides what the library should offer.
- **No toolmode layer.** The app writes its own. Whether it later moves into the library is a separate question.
- **No list widget shows a selection of several items.**
- **No fixed layout for the whole screen,** and the layout manager has nothing specific to mobile. Stage 5.
- **The tab widget.** The owner expects theming bugs. Its source has a comment that some z-index code "breaks mobile".
- **The simple framework has no documentation file.** Writing one is a by-product of this work.

Build and test tooling tied to `example/`:

- The esbuild script, the NW.js and Electron launchers, the CDP page match, the `typecheck` script and the format globs each name it.
- `gen-datapaths.mjs` and `resolve-struct-imports.mjs` default to its data API.
- **There is one datapath catalogue.** The lint rule `pathux/valid-datapath` is on for every file and reads `generated/api-paths.json`, so the new app's paths would be checked against the other app's catalogue. Each app needs its own.
- The root `tsconfig.json` does not include a new folder at the root.
- Whether esbuild and tsgo resolve an import of the library by its package name from inside the repository is not checked. Stage 1 checks it.
- The Playwright projects for mobile are commented out. Turning them on runs every spec, so they need a match pattern, and Mobile Safari needs WebKit installed.

The UX model on real widgets:

- Only tool buttons and toolpath menu rows write a meta tag today. Everything in group C of the task list is still to do.

## Stages

Status values: `todo`, `in progress`, `done`.

### Stage 0: owner decisions — done

The owner settled every decision that blocks stage 1 on 2026-12-04. They are listed under "Decisions for the owner".

### Stage 1: the detailed implementation plan for the desktop app — done

Done on 2026-12-04. The four documents are listed at the top of this file.

- **Three agents read the library first,** without opening `example/`: the app framework and editors, the tool system with undo, the data API and files, and the build and test tooling.
- **The design problems this plan named are settled.**
  - Raster undo uses tiles of 64 × 64 pixels, copied before the first write and again when the stroke ends. Redo writes the second copies back and never runs the brush again. The app turns the stack's memory limit on.
  - The blur brush has no separate preview. A stroke is a modal op that writes the layer's own pixels, and a cancel restores them from the tiles.
  - The tool mode is one value for the app, held in a tool settings object that is saved in the file and kept off the undo stack.
  - Each canvas instance holds its own pan and zoom. A command reaches the instance the context returns, which is the limit noted in the fault list above.
- **Every library fault above was confirmed or corrected,** and each has a task or is marked as left. The reading found more: a cancel of a modal op drops the redo entries, no key-up reaches an area, a refusal from a hotkey or a tool button reaches nobody, `app.save_as` does not exist, and the web dialogs have a fourth fault.
- **The app contains every feature in the table above.** Three rows needed a change to the design:
  - A layer's `revision` is a read-only datapath, so something declared changes with the pixels.
  - Undo and redo have a button, a menu row and a hotkey, and so does the command that adds a raster layer.
  - Space held down pans through the canvas area's `on_keydown` and `on_keyup`, which needs a library fix first.
- **Two agents with fresh context pressure-tested the documents.** One checked the designs against the library's source, and the other checked coverage of this plan, leaks of the UX model, and whether the plan can be carried out. Section 10 of the implementation plan lists what changed.
- **The documents were split** to stay under 35 KB each.

### Stage 2: library and build work the app needs first — done

Started and finished on 2026-12-04, in the session `pathux-paint-app`. The planning session made the worktree `C:\dev\path.ux-paint-app` on branch `paint-app` and wrote its Claude settings. The builder marks each task's status in the implementation plan on that branch, so this file does not repeat it.

The tasks are in section 5 of the implementation plan. In outline:

- The build tools, the launchers, the CDP helper, `typecheck`, the format globs and the datapath catalogue work for a second app folder.
- `file.ts` writes binary data without a plain array, and a layer's pixels are stored as a buffer.
- The web file dialogs work, or the fault is confirmed as out of reach and recorded.
- Undo and redo are ToolOps with toolpaths.
- `example/` keeps working until the owner retires it.

What the builder reported, as 16 commits on `paint-app` from `b2c6bae1` to `4220d0d4`:

- Tasks T1 to T7, L1 to L5, L10 and L11 are each one commit.
- One library gap was not in the notes: `IContextBase` was not exported from the entry point. The fix adds a name to the public surface.
- Six of the 26 tests in playwright/richtext/forms.spec.ts fail, before and after the change to their URL. The fault is older than this work and nobody has looked into it.
- happy-dom cannot hold a whole screen, so the load hooks of task L2 were checked in NW.js and not in a unit test.
- The planning session checked that no commit touches a path on the reading ban and that the settings file is not committed. It did not run the tests again.

### Stage 3: the desktop app — done

Built by an agent in milestones, each one runnable and committed. Section 6 of the implementation plan gives each milestone's contents and its done conditions. The builder stops for a code review after milestones 3 and 6. In outline:

1. The shell: app state, the four editors, the main menu, new, save and open.
2. The canvas: raster layers, the draw brush, pan and zoom, undo for strokes.
3. The Properties editor and the Layers editor: brush settings, the falloff curve, the layer list.
4. The blur brush.
5. Vector shapes and the toolmode layer.
6. Files with every kind of layer, round-trip tests and export to PNG.

- Done when all of these hold:
  - Typecheck, tests and lint pass.
  - The app runs in NW.js, in Electron and on the web in Chromium.
  - A file with every kind of layer survives a round trip.
  - The plan's list of commands that change the document exists, and each has a test that runs it, undoes it and redoes it.
- A code review by an agent follows the stage, as in the prototype run.
- **A review of the UX follows as well, before any rule is written.** It records what is inconsistent or awkward in the running app. Stage 4 compares its rules against that record.
- Faults found in path.ux are listed in this plan and fixed in the library.
- **The reviews are recorded in [the stage 3 record](2026-12-04-paint-app-stage-3-record.md)**: the code reviews after milestones 3 and 6, what the builder fixed, and the UX faults that the code reviews found. The UX review is [a record of its own](2026-12-04-paint-app-ux-review.md).
- **Where the stage stands.** The builder's six milestones and both rounds of review fixes are committed on `paint-app`, ending at `cbdc321a`. The owner tried the file dialogs by hand in Electron, NW.js and a browser on 2026-12-04, and marked the stage done. The branch landed on `master` on 2026-12-05 by rebase and fast-forward, 60 commits, not pushed.
- Tasks B1, B4, B6 and B7 of the task list can run on the mock while this stage runs.

### Stage 4: the UX model on the desktop app — done

- **This stage gets its own detailed plan and pressure test** before work starts. That plan turns the table under "What it tests in the UX model" into acceptance checks.
  - Written and pressure-tested on 2026-12-05: [the stage 4 plan](2026-12-05-paint-app-stage-4.md). The owner decided its section 4 the same day. The stage was done on 2026-12-09.
- Carry out group C of the task list against the app: nodes from the builders, state bound to datapaths, an action id on `HotKey`, buttons that disable from `canRun`, a machine table on a modal ToolOp, a trace recorder with stated boundaries, emission.
- Write the app's desktop rule set, starting from the UX review of stage 3 and the prototype's house rules, and run the checker.
- Fix the UX until the rules pass, and record each change with the finding that asked for it.
- **Record what the stage says about usefulness:**
  - Faults the rules found that the UX review had missed.
  - Faults the review found that no rule could state.
  - What it cost to describe the app, and which parts of the app had to change to be described.
  - What did not fit the language.
- It needs the owner's answers to A1, F1 and question 6 in the task list, and tasks B1, B4, B6 and B7 finished.

### Stage 5: what the mobile shell needs from path.ux — done

- Planned in [its own plan](2026-12-17-paint-app-stage-5.md). Done there: the mobile switch, a
  fixed layout with a desktop and a mobile layout per file, cancel, the second finger and the
  pinch, the help picker, the keyboard, the tab widget on touch, and the mobile Playwright
  project.
- Left to stage 6, or to the owner: the iPhone project (D7), the phone layout's clipping
  (accepted until stage 6), and scaling the tab stroke by dpi (todos.md). The owner checked the
  keyboard on an Android phone on 2026-12-18; the stage 5 plan records the result.

- Audit the tab widget's theming and fix what is found.
- Add a fixed layout to the screen manager: no draggable borders, no area tab bar, no splitting or merging.
- Touch handling for the gestures the app uses:
  - A system cancel has to reach a modal ToolOp as a cancel.
  - A second finger during a stroke has to be able to turn it into a pinch, or end it with nothing committed.
  - Pan and zoom need a two-finger gesture, since touch has no wheel and no middle button.
- One switch for "mobile". The shell is chosen at start-up, while theme sizes and the help picker follow a check of the user agent, and the two can disagree.
- The on-screen keyboard and the viewport when a text field has focus.
- The repair to the help picker that the smartphone report asks for.
- Turn the mobile Playwright projects on for the specs that suit them.

### Stage 6: the mobile shell — done

- The [design](2026-12-18-paint-mobile-shell-design.md) and the [plan](2026-12-18-paint-mobile-shell.md)
  hold the details. The owner checked it on an Android phone on 2026-12-19 and 2026-12-20.
- Left open in todos.md: dragging one corner of a shape, and a visual explainer for the help picker.
- iOS is untested, as stage 5 left it.
- A second shell over the same document, tools and editors, chosen at start-up.
- It starts from the smartphone UX report. That report proposes command sheets, action bars that follow the selection, inspector sheets, and marking menus that are prepared before they open and frozen while open. It also requires that losing ownership of the pointer leaves nothing committed.
- Every command needs a route that does not use a key. Undo and redo are the first cases.
- The frontend design skill is used here as well.
- **This stage gets its own detailed plan and pressure test** before work starts. That plan says what the two shells share.

### Stage 7: mobile rules — done 2026-12-21

- [The plan](2026-12-20-paint-stage-7-mobile-rules.md) holds the steps and the owner's decisions. The change log is in [part one](2026-12-20-paint-stage-7-log.md) and [part two](2026-12-20-paint-stage-7-log-2.md), and [the language record](2026-12-20-paint-stage-7-unsaid.md) lists what the language could not say.
- No touch view has a violated finding.
- **Does one model serve both shells?** Partial: yes, with two exceptions. The model of the touch shell has `paint.discard_and_new()` and `paint.keep_unsaved()`, and the desktop's has not, since the states it is read in never open the question that runs them (log M54).

The stage was asked to:

- Move the desktop rule set to touch with the prototype's transformation, and settle by hand the rules it hands to a person.
- Add the rules that only matter on touch, with sizes that the host measures.
- Change the shell until the rules pass. The agent keeps a log in the repository of each change and the finding that asked for it.
- Check whether one model serves both shells, as it did for the prototype's mock app.
- Record what the language could not say. A gesture with two fingers is one known case, since no event in 3.6 names it.

### Stage 8: write-up — written 2026-12-21, one decision pending

- [The write-up](2026-12-21-paint-stage-8-write-up.md) lists what changed and where each finding of stage 7 went.
- Fold the findings into the language plan and the task list. Done:
  - the language questions carry the findings ([questions 1 to 37](2026-12-03-ux-model-language-questions.md), and [38 to 44](2026-12-03-ux-model-language-questions-2.md), which are new);
  - the task list has notes and two tasks done ([the list](ux-model-lint-tasklist.md)), and group K is new ([K1 to K12](ux-model-lint-tasklist-stage7.md));
  - [the analysis of the stage 7 build](2026-12-21-paint-stage-7-ux-model-use.md) is in the repository.
- The owner decides whether the app replaces `example/`. **Decided 2026-12-21: paint replaces `example/`,** against the write-up's recommendation to keep both. A showcase app written from scratch takes over `example/`'s demonstrations later (todos.md). The replacement has a plan of its own.

## Agent transcripts

- Claude Code saves each subagent's transcript under the session's folder in `~/.claude/projects`, as one `.jsonl` file for each agent. The files are removed after a retention period.
- At the end of each stage that an agent carried out, its transcript is copied to `paint/artifacts/transcripts/` (decided). The planning session does the copying. The agent that builds the app is not asked to.
- That folder is ignored by git, because a transcript holds local paths and whatever else passed through the session. The ignore entry is added when the folder is created.
- The repository gets the analysis and the change logs. Stage 7 is the stage the owner most wants to analyse.

## Decisions for the owner

Decided on 2026-12-04:

- **The folder** is `paint/` at the repository root.
- **The editors** are the four above: both a Properties editor and a Layers editor.
- **Raster technology** is Canvas 2D, with the blur brush reading and writing pixel data. WebGL is the alternative if blur is too slow.
- **The implementing session** is on Opus at high effort, and the owner launches it in the builder's worktree.
- **Transcripts** are kept in `paint/artifacts/transcripts/`.
- **The app's author does not see the UX model** while the desktop app is written. The app is made first, then reviewed, then given rules, then fixed.

- **`app.save` may change for other apps** (task L4). Save writes to the remembered file without a dialog, and a new `app.save_as` always asks.
- **The reading ban is enforced by deny rules** in Claude's settings, as well as by the wording in `paint/CLAUDE.md`. "Constraints on how it is built" says where the rules are and what they do not cover.
- **Scope.** The plan leaves out resizing a document, and keeps export to PNG, reordering of shapes and layers, and a brush list that can grow. A file restores its brushes and its screen layout when opened.

Blocking later stages:

1. **The mobile target.** Proposed: a phone in portrait first. How a tablet with a keyboard is treated is open question 22 of the language plan.
2. **Whether the toolmode layer stays in the app** or moves into the library once it works.
3. **Whether stage 4 waits for the pressure test of the language plan** (F1 in the task list). Decided 2026-12-04: it waits.
4. **Which review findings to accept** (A1 in the task list). Stage 4 builds on them. Decided 2026-12-04: all five.

## Risks

- **Size.** This is several times the prototype. The stages are ordered so that stopping after stage 3 still leaves a working app, and stopping after stage 4 still answers most of group C.
- **Raster undo and file size.** Pixel data in undo steps and in files grows fast, and the undo stack does not limit its memory unless it is told to.
- **Blur speed** on Canvas 2D for a large radius.
- **The library work is larger than the app work** in stages 2, 4 and 5. Group C alone has seventeen tasks.
- **The web build.** If the file dialogs cannot be fixed, the app does not save on a phone's browser, and the mobile shell needs another way to reach a file.
- **One datapath catalogue for two apps** gives false lint findings until stage 2 splits it.
- **The app may be hard to describe.** That would be a finding about the language. The rules under "Kept describable" keep avoidable difficulty out, so what remains points at the language or at path.ux.
- **Two shells drifting apart.** If the mobile shell copies editor code, the two models stop being one model.
- **Changes to `scripts/path-controller`.** It is a submodule, so each change there is committed separately, and the owner is asked before its default branch moves. The touch mapping and the undo stack both live in it.

## Pressure test of this plan (2026-12-04)

An agent with fresh context checked this plan against the library, without opening `example/`. Its findings are folded in above. The main ones:

- One library fact was wrong. Touch is mapped onto mouse handlers, and a system cancel arrives as a release.
- Five faults in the library were missing from the plan: the byte-by-byte save, the web file dialogs, undo with no toolpath, the undo memory limit, and the global that `app.save` relies on.
- The build tooling list was incomplete, most of all the single datapath catalogue.
- Three rows of the test table needed a caveat, and four more rows were added.
- The rule about datapaths was too narrow, and a rule about select-all and select-none was missing.
- Stage 4 had no plan of its own and depended on mock experiments that nothing scheduled.
- The mobile stages left out two-finger gestures, a stroke that turns into a pinch, a route for undo without keys, and the on-screen keyboard.
- Three of its statements were spot-checked by hand and held: the touch mapping, the plain array in `file.ts`, and the closures on Ctrl+Z.
