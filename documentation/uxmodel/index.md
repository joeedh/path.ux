# The UX model and its checker

This guide is for a developer, or a coding agent, building an app on path.ux who wants to describe
the app's UX in the UX model, run the checker over it, and act on what the checker reports. The
paint app (`paint/`) uses all of it, so the examples come from there.

- The language and the checker live in `scripts/uxmodel/`.
- The adapter that reads a running app into a model lives in `scripts/uxadapter/`, imported as
  `path.ux/uxadapter`. That entry also re-exports a few pieces of the language (`schemaFromJSON`,
  `Selection`, `Mode`, `and`, `or`, `not`).
- The checker has a package entry, `path.ux/uxmodel` (`scripts/uxmodel/index.ts`), a list of named
  re-exports: `check`, `rulesFor`, `houseRules`, the JSON readers, the library protocols and rules,
  the profiles and the predicate helpers. `tests/uxmodel/entry.test.ts` pins the list. The runner's
  helpers for a consumer are `path.ux/uxmodel/config`, `path.ux/uxmodel/playwright` and
  `path.ux/uxmodel/guard`. The `pathux` barrel exports neither directory.
- [The UX model adapter](../uxadapter.md) covers in detail what the adapter reads and what it cannot
  read. [The UX model recorder](../uxrecorder.md) covers recording traces. This guide links to both
  rather than repeating them.

## The pages

1. This page: what the model is for, what it is not, and how the pieces fit.
2. [The language](language.md): kinds, terms, scopes, commands, nodes, routes, keymaps, machines,
   protocols, rules, waivers and evidence, each with an example, then a small model built by hand
   and checked.
3. [Declaring what the adapter cannot read](declaring.md), with paint's declarations as the
   example.
4. [Running the checker](running.md): the command line (`run`, `init`, `export`, `check` and
   `help`), the specs, the commands to run on each commit, saved views and when to regenerate them,
   and traces.
5. [Reading findings](findings.md): statuses, `given`, the finding codes and their fixes, waivers,
   and common mistakes.
6. [Using the UX model in your own app](consumers.md): setting up the runner, the reader, the
   specs and the rules in a repo that pins path.ux, saving the model the running app describes
   and checking it later, and starting an app from its model.

## What the model is for

The model is a description of an app's UX held as data: its commands, the controls and keys that
reach them, the state they read and write, and the pointer gestures that run them. The checker
reads the description and a set of rules, and reports which rules hold.

It answers three sorts of question:

- **Questions about the design, from the model alone.** Can every command be reached by a menu row
  or a button? Is a key bound in one keymap always taken first by another? Can every gesture be
  cancelled? These are proved or refuted for every state the model allows, with no app running.
- **Questions about whether the description is true, from a snapshot.** A snapshot records the app
  at one moment: each term's value, each command's answer to `canRun`, and each control's presence
  and enabled state. The checker compares the snapshot with what the model declares, so a wrong
  declaration shows up as a finding.
- **Questions about behaviour over time, from a trace.** A trace records each input with the
  state before and after it. Trace rules ask things like "a refused command changes nothing" and
  "Escape during a drag puts everything back".

What it is not:

- **Not a test of what the app draws.** Colour, layout and clipped text are outside the language.
  Paint measures sizes and positions beside the snapshots and holds them to rules of its own, but
  the model has no fact for where a control sits.
- **Not a replacement for unit tests or Playwright specs.** It checks claims the app makes about
  itself. A command that does the wrong thing to the document, while changing only the terms it
  declares, passes every rule.
- **Not complete for any app.** The adapter reads what path.ux can see (tool buttons, bound
  widgets, menus, keymaps) and nothing else. Anything built from raw listeners has to be declared
  by hand, or it is invisible. A rule that finds nothing may have had nothing to look at; see
  [Common mistakes](findings.md#common-mistakes).

## How the pieces fit

1. The app runs in a page that also loads a reader. In paint the reader's entry is
   `paint/uxmodel/page.ts`, which `pnpm run build` bundles into `paint/dist/uxmodel.js`, and
   `paint/uxmodel/index.html` is the page that loads it.
2. The reader calls `readApp` from `path.ux/uxadapter` with a list of states to drive the app
   through and the app's hand declarations. It returns `{ schema, side, problems }`: `schema` is
   the model's JSON form, `side` holds what the model has no field for, and `problems` lists the
   model's own faults.
3. A Playwright spec takes snapshots in many states with `readSnapshot`, and can record traces with
   the `Recorder`.
4. Node code reads the JSON back with `schemaFromJSON`, `snapshotFromJSON` and `traceFromJSON`,
   builds a rule set, and calls `check(model, rules, { snapshot, trace })`.
5. The findings are written as a text view and compared with a committed copy under
   `tests/uxadapter/views/`. A change in the findings fails the spec until someone reads it and
   regenerates the view.

## Where to read more

- [The UX model adapter](../uxadapter.md): what is read, the declarations, snapshots, instances, and
  paint's reading in detail.
- [The UX model recorder](../uxrecorder.md): traces, settling and the recorded paint specs.
- `paint/CLAUDE.md`: the rules paint's code follows, several of which exist so the model can
  describe it.
- How builders actually used the checker, and what confused them:
  [stage 6](../plans/2026-12-19-paint-stage-6-ux-model-use.md) and
  [stage 7](../plans/2026-12-21-paint-stage-7-ux-model-use.md).
- What the language cannot say yet: [the stage 7 language record](../plans/2026-12-20-paint-stage-7-unsaid.md).
