# Paint stage 8: the write-up

Stage 8 of [the integration plan](2026-12-04-paint-app-integration.md), written on 2026-12-21. It folds what stage 7 found into the language plan and the task list, records the owner's decisions made since stage 7, and sets out the facts for the owner's decision about `example/`.

## What changed

- [The analysis of the stage 7 build](2026-12-21-paint-stage-7-ux-model-use.md) was copied into the repository. Its content is unchanged, except that one sentence puts an alternative in brackets for the prose lint and prettier aligned its tables. It is the counterpart of [the stage 6 analysis](2026-12-19-paint-stage-6-ux-model-use.md).
- [The first questions file](2026-12-03-ux-model-language-questions.md) has a note marked _Paint, stage 7_ under questions 13, 14, 20, 22, 23, 24, 26 and 32 to 35, and under the claim in section 10 that one model can pass a desktop and a touch rule set.
- [The second questions file](2026-12-03-ux-model-language-questions-2.md) is new, and holds questions 38 to 44. With the notes added, the first file is 31 KB, and the new questions would have taken it past 35 KB.
- [The language plan](2026-12-03-ux-model-language.md) lists the new file among its parts and has a status line for this revision.
- [The task list](ux-model-lint-tasklist.md) has notes on B10, B12, C10, E9, E11 and I0, marks E10 and E13 done, adds H8 and points to group K.
- [Group K](ux-model-lint-tasklist-stage7.md) is new, and holds K1 to K12.
- todos.md has one new item, about `withAttemptWrites` (K12).

## Where each entry of the language record went

The entries are those of [the stage 7 language record](2026-12-20-paint-stage-7-unsaid.md).

- A task in the table is where the work is tracked, and an open task means the entry is not resolved.
- N1, N3 and N13 are tracked only by E9, and N11 only by E11. Both tasks are owner's decisions and stay open.
- Only N10 is resolved, by E10, and only for paint. Its question for the language (23) is still open.

| Entry | Subject                                     | Question | Task      |
| ----- | ------------------------------------------- | -------- | --------- |
| N1    | A gesture with two fingers                  | 22       | E9        |
| N2    | Android's Back                              | 38 (new) |           |
| N3    | Typing without hotkeys                      | 22       | E9        |
| N4    | Facts held in side tables                   | 20       |           |
| N5    | A popup that leaves its subject in view     | 39 (new) |           |
| N6    | A marking menu's hold and fixed rows        | 40 (new) | C10       |
| N7    | Openers that run no command                 | 14       |           |
| N8    | State with no datapath                      | 13       |           |
| N9    | Targets that are not nodes                  | 20       | K4        |
| N10   | The same place in every editor              | 23       | E10, done |
| N11   | A limit counted in one row                  | 24       | E11       |
| N12   | Rules that pull against each other          | 26       | B10       |
| N13   | A profile that names an app's own facts     | 41 (new) | E9        |
| N14   | Parts of a shell that are not editors       | 42 (new) |           |
| N15   | What a popup was opened for                 | 43 (new) |           |
| N16   | A panel that serves controls in many scopes | 44 (new) | K5        |

## What stage 7 answered for B12 and questions 32 to 35

- **B12 and question 32:** no touch rule needed a count over a run of inputs or a state that must change.
  - One touch rule used who took an input: `paint.brush-settings-undo-alike` leaves a change open when a key went to no control of the model. A second, `trace.quiet-refusal`, decides nothing on touch because the recorder does not say what took a tap on a disabled control.
  - `touch.scroll-runs-nothing` needed to know which scopes an input opened, and a trace state now holds them.
  - The desktop's UX review asked for "who took the input" too, so both rule sets want it. The proposal is to grow the trace form by those two needs (K9). The evidence is two touch rules, so this is a proposal and not a finding.
- **Question 33:** one more case of a relation across an input. A gesture that loses its finger must leave the app as it was, and the sessions spec checks that in its own code.
- **Questions 34 and 35:** no new evidence. No touch rule needed keyed state, and none bound a machine or a focus term through a claim.

## The owner's decisions since stage 7

- The limit of 5 tool buttons is counted for each row. The main bar and its context row are counted apart (log M59, question 24, E11).
- A slider's floating panel makes one undo step of everything done in it (log M59, question 44, K5).
- The desktop hides Color for a blur brush, as the phone does (log M59, commit `d08ebbeb`).

The source for the three decisions above is log M59. The owner confirmed the four below on 2026-12-21, in conversation after commit `b49cce5a`, when they agreed to the recommendations of the build that worked through the to-dos.

- A corner drag stays an input of `shape.translate`. The op's `part` input names the corner, so the drag has the one undo name "Move" and needs no new command in the model (built in commit `f591afa1`).
- The desktop keeps its new Help menu, whose Read About a Control runs `help.pick` (built in commit `b49cce5a`).
- The help guide counts help as read when it stays up for 0.6 s, and stops coming by itself after two runs in which help was read (built in commit `b49cce5a`).
- `withAttemptWrites` should leave `doc.unsaved` off the tools in `NOT_EDITS`, and `lastRefusal` too if that is right, so that `help.pick` and `paint.export_png` leave `writes_unseen`. It was agreed as a separate, later change. It is an open item in todos.md (task K12), and was not fixed here.

## Does paint replace `example/`?

**Decided by the owner on 2026-12-21: paint replaces `example/`.** The owner chose the first option below, not the recommendation. The features that only `example/` shows will be shown again by a showcase app written from scratch, an item in todos.md. The facts below are what the replacement has to deal with.

### What depends on `example/`

- **Type-checking.** `pnpm run typecheck` has three passes, not two as the root CLAUDE.md says: the library, `example/tsconfig.json` and `paint/tsconfig.json`.
  - tsconfig.structcatalog.json also includes example/\*\*/\*.ts, so the typed `api.updateFrom<T>()` catalog is checked against the example app's structs.
- **Building.** buildtools/esbuild.mjs bundles example/core/app.ts to example/dist/app.js, beside paint's two bundles.
- **Formatting and linting.** `format` and `format:check` cover `{scripts,example,paint}`. eslint.config.js has overrides for example/\*.cjs.
- **Launchers.** `pnpm nwjs`, `pnpm electron` and `pnpm cdp` open `example/` unless they are given `--app=paint`. The default is set in buildtools/nwjs.mjs, electron.mjs and cdp.mjs.
- **The library's own browser tests.** Six specs open the server's root page, and servers/index.html redirects it to /example/index.html. They are basic.spec.ts, gallery.spec.ts, richtext.spec.ts, theme_vars.spec.ts, and richtext/composition.spec.ts and richtext/markdown.spec.ts.
- **Unit tests and fixtures.** Five files under tests/richtext and four fixtures under playwright/richtext import modules from example/editors/properties (the forms demos, the YAML forms and the note plugin).
- **Generators.** `pnpm run gen:paths` reads example/api/api_define.js unless it is given another factory module, and documentation/GettingStarted.md points at that file.
- **Documentation.** Nine documents outside documentation/plans name `example/`: debugging, dock panels, GettingStarted, both JSX documents, listbox, NodeEditor, rich text and rich text plugins. The Theming section of the root CLAUDE.md points at example/theme.ts and example/core/app.ts as working examples, and its Build and NW.js sections describe `example/` as the app to type-check and run. documentation/theming.md does not name `example/`.

### How each app reaches the library

- **paint imports the library the way a consumer does.** Outside paint/artifacts/ (which paint/tsconfig.json excludes), its 93 source files import only `path.ux` (67 imports) and `path.ux/uxadapter` (21), and no relative path into scripts/. paint/artifacts/review/review.test.ts does import from scripts/. The package's own `exports` resolve both names to the source.
- **`example/` reaches into scripts/.** It goes through its shim example/pathux.ts, which re-exports ../scripts/pathux, and it also imports about 18 other module paths directly. Most are rich text modules, and most of those are not exported by the barrel (form_schema, form_declarative, plugins, widget_codec, markdown and others). The rest are scripts/core/context_base and scripts/graph/graph.js.
- So the second typecheck pass does not show that `example/` uses only the public surface, which is what the root CLAUDE.md says it is for. The paint pass is closer to that.

### What each app shows

- **Shown by `example/` and not by paint:** the node editor, the asset gallery, rich text with its forms and markdown, the theme editor, dock panels, xmlpage and JSX pages, an event graph, a log editor and a workspace editor.
- **Shown by paint and not by `example/`:** toolmodes, modal gesture ops with cancel, a second shell for phones, the help picker, mass set, an app menu bar, raster painting, and a full UX model with its rules and golden views.

### The options

- **Replace `example/` with paint.**
  - Every feature in the first list above moves into paint or loses its demonstration.
  - The six library specs and the nine test and fixture files move to paint or are rewritten.
  - `gen:paths`' default, tsconfig.structcatalog.json, the typecheck script, the format globs, the eslint overrides and the launchers' default all change.
  - Nine documents and the root CLAUDE.md's Theming, Build and NW.js sections change.
  - paint's UX model would have to describe each new editor, or its golden views and findings would change with every one. The app would also stop being a focused integration test of the UX model.
- **Keep both as they are.**
  - Nothing changes now. The specs, tests, generators and configs above keep working as they are.
  - Two apps stay under maintenance, and the root CLAUDE.md keeps saying that the second pass checks the public surface, which `example/`'s deep imports make only partly true.
- **Make paint the reference app, and keep `example/` as the showcase that the library's tests use.**
  - The launchers default to paint. The root CLAUDE.md's Theming section names paint as the working example for an app (paint/core/theme.ts and paint/app.ts), and its Build section says that the paint pass type-checks the public surface.
  - `example/` keeps its features, its six specs, its test files, `gen:paths`' default, the struct catalog's tsconfig, and its format and eslint entries. Its deep imports either move to the barrel or a declared subpath, or are accepted and documented as a showcase's privilege.
  - The cost is the default in three launcher files under buildtools/, and edits to three sections of the root CLAUDE.md. Optionally, `gen:paths` could later default to paint as well.

### Recommendation

- The third option: paint becomes the reference app, and `example/` stays as the showcase that the library's tests run on.
- The reasons:
  - paint already does the job that the root CLAUDE.md gives `example/`, since it is the one app that reaches the library only through its public names.
  - The library's browser tests and the rich text tests depend on `example/`'s features, and paint has none of them.
  - Moving those features into paint would enlarge its UX model for no gain to the model's integration test, which is what paint is for.
- Whichever option is chosen, the root CLAUDE.md is out of date in two places: typecheck has three passes, and the pass that checks the public surface is paint's.
