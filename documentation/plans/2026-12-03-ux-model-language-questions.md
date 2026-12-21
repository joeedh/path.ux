# UX model language: open questions and claims to falsify

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Sections 9 to 10. Section numbers are shared by every part, and the list of parts says which file holds each.
Questions 38 to 44 are in [the second questions file](2026-12-03-ux-model-language-questions-2.md).

## 9. Open questions

1. **Surface syntax of the emitted text.** TS-flavoured generics (as the sketch) or a flatter form? Emission is by machine, so the choice is about LLM and human reading only, and canonical formatting.
   - Applied from the prototype: the frontend form is plain TypeScript declarations (6.1).
   - The text the prototype emits is a flat form with one declaration to a line, and its reader answered 15 of 15 questions (6.5). The choice between that and a TS-flavoured form is still open.
2. **Type-system power.** Do protocols need parametric kinds (`Selection<K>`) as a real generic mechanism, or is a template expanded before checking enough? Parametric roles (`toolmode(m)`) assume at least simple parameters.
   - _Prototype:_ a protocol took its kind as an ordinary argument of the claim, with no generic mechanism (3.7). Parametric roles were not exercised.
3. **Expression language.** Decided for now: the closed predicate form is enough. Revisit if a surveyed rule needs arithmetic; facts computed by the host remain the escape.
   - _Prototype:_ no rule in either mock app needed arithmetic. `atLeast` compares the size of a set with a constant. A test for the kind of a member was wanted once and left out (question 16).
4. **Who evaluates `derive`.** Decided: the installing call evaluates closed predicates and emits them; `opaque(fn, {reads})` covers the rest (3.5, 6.2). Remaining detail: how `reads` is verified in debug mode, and whether path.ux datapath observation supplies change notification for closed predicates.
   - _Prototype:_ a trace verifies `reads` by looking for an answer that flips while no declared read changed (3.5). That finds an undeclared read only when a trace happens to exercise it.
5. **Per-object modes and multi-object edit** (Blender). Decided in part: multi-object edit is in version 1 as a `participants` set on the mode variant (section 4). Deferred: a mode stored on each object, and gizmos owned by objects. Remaining detail:
   - How `items` binds when each participant keeps its own selection store: a union of several paths, or one store the host supplies.
   - Whether `active` is one element, or an active object plus an active element in each participant.
   - Whether keyed state can be added later without changing ids or existing `implements` bindings. Deferring per-object modes is only safe if it can.
6. **Where the language implementation lives and in what language.** It must run headless in Node and inside forgedcc; path.ux (TS) is the likely host, with coredcc supplying kinds and commands. Any coredcc change is for `forge-planner`. Grounding found that path.ux and coredcc each already expose a command catalog, refusal reasons and watched datapaths to TypeScript without a window (11.2, 11.5).
   - Decided in part on 2026-12-05, for path.ux: scripts/uxmodel holds the language and imports nothing from the library, and scripts/uxadapter beside it holds what reads a path.ux app. What forgedcc needs is open.
7. **Snapshot cost on large scenes.** Sampling policy for families, and what an LLM actually needs from a 3D snapshot.
8. **Generated model view files:** checked in (stable, reviewable, can drift) or generated on demand (always current, needs a runnable build)?
   - _Prototype:_ the view files were checked in and a test compares them with a fresh emission, so they could not drift. That worked for two mock apps that build with no DOM, and it does not settle the question for a host whose builders need one.
9. **Migration:** existing `StdUXMeta` records and Visualnovel `uxmodel` records as the first emitters; which protocols to write first, to test the language against a real editor?
   - _Prototype:_ nothing was tried against `StdUXMeta` or a real widget (question 19).

Raised by the grounding pass (section 11):

10. **Ids.** Decided: a scope the author declares, a key that says what the control does, and the thing it acts on as a separate field (3.3). The alternative was to add a key to every builder and derive the scope from container nesting; no builder takes a key today, and Visualnovel tried tree-shaped paths and dropped them (11.1 item 2).
    - Remaining detail: whether to split Visualnovel's `on` into two fields from the start, one a discriminator the author picks and one the subject. Proposed, not agreed.
    - Visualnovel uses the decided scheme (read in its renderer/rules/anchors.ts and toolmeta.ts):
      - The scope is a "home" from a closed, declared list: an editor id, the header, or one of the toolbar popups. Nothing derives it from the widget tree.
      - A control's key says what it does: `cmd:<command id>` or `fx:<effect id>`, with an optional `#<on>` that the author supplies to tell two controls apart. A row that selects something is `item:<kind>/<key>`, where the key is a domain id and never an index or a label.
      - The props a control acts on stay out of the identity, because they differ between a fixture and the live screen.
      - A test asserts that no key appears twice in one home.
      - Its remaining trouble is `on`, which serves as both the discriminator and (often) the subject. That is the source of the 72-of-295 mismatch in 11.1 item 2.
11. **A fixture tier.** Decided: fixtures are left out altogether for now. The aim is checks that are more formal than the ones Visualnovel has, and a fixture system is added later only if that turns out not to be possible (section 2).
12. **Tool-button disabling.** Decided: `c.tool` disables its button from `canRun`, and the check may be asynchronous. Inputs are covered by `container.toolPanel`.
    - `toolPanel` builds one widget for each input, bound to `toolDefaults.<toolpath>.<input>`, and then the tool's button. The default `ToolOp.invoke` loads those saved defaults, so an op built through `api.createTool` carries them. Menu rows already build the op for their check that way.
    - The inputs are therefore datapaths. A change to one can be watched and can trigger a new check.
    - Remaining detail: what triggers a new check when state other than the inputs changes (polling, or a watch on the declared reads), and what the button shows while an answer is pending. Menu rows stay disabled until the answer settles.
13. **State with no datapath.** May `implements` bind to a host accessor function as well as to a path, and where does the type of that state come from?
    - Applied from the prototype: a binding may be an accessor, and the type comes from a term declared once at module level (3.1).
    - Remaining detail: how a term whose type is a variant, a reference or a set binds to a path.ux datapath, since the data API has none of those (11.1 item 4).
    - _Paint, stage 7 (N8):_ the phone's command sheet has a search text, a scroll position and a list of pinned commands, and none of them has a datapath. `phone.sheet` has one, which is read-only and has no control bound to it. Specs hold all four, and no rule reads them.
14. **Uncovered handlers.** Drop the automatic report and define coverage by what is declared, or add a lint for raw listeners in application code?
    - Applied from the prototype: coverage is defined by declaration (section 2).
    - A lint for raw listeners in application code was not tried. It would cover part of what no tier sees.
    - _Paint, stage 7 (N7):_ the phone's Tool tile, its sheet tiles, More and the Commands button run plain callbacks that open a container and run no command. Each now carries a meta tag that says what it opens (log M27), and may declare what it writes (M41). Before the tags, 49 of the first 93 touch findings came from controls the model did not know were openers.
15. **Input precedence.** Decided: the model states the precedence explicitly. It has to respect how path.ux already divides keyboard handling, and must not describe or introduce a second dispatch path.
    - **Keys reach one of two places.** An element that holds input focus (a text box) captures its own keyboard events. Every other key goes to the single global handler, which resolves an ordered list of keymaps from the active editor and then the screen keymap.
    - The model's keyboard chain for an editor is therefore the list its `getKeyMaps()` returns, in order. A mode or a gizmo contributes keymaps to that list. Neither handles keys itself.
    - A focused input element is declared as an owner of the keyboard while it has focus (3.6). It sits outside the keymap chain.
    - **The pointer has its own chain,** separate from the keyboard's: modal capture first, then the order the editor gives its gizmos, its mode and its navigation.
    - The keyboard chain includes the two fallbacks the global handler has today: `testAllKeyMaps`, which tries every other area, and the area's `on_keydown` (decided).
    - Applied from the prototype: a mode contributes a machine with a condition, listed before the editor's own machine on the same surface (3.6). The diagram app's drawing tool needed nothing else.
    - Not tested: the order among gizmos, a mode and navigation.
16. **Selection over several kinds.** One `Selection` over a sum of kinds, or two instances with declared clearing rules between them?
    - Applied from the prototype: one claim for each kind, each with a label, and an ordinary invariant between them (3.7).
    - Open: whether to add a test for the kind of a member to the predicate language, and how to tell the solver that two sub-kinds are disjoint (section 7).
17. **DCC terms in the core language.** Decided: a space is a name the host declares, `view dependent` means that bounds depend on a view transform, and `emitSnapshot` takes a named view where it took a `camera` (3.4, 6.3).
    - Applied from the prototype: the resolution query and the static anchor map (3.4).
    - Still awaiting agreement: the split of the library in section 4. The prototype supports it and tested only `Selection`.
18. **Formal preconditions for tools.** With fixtures out, a `require enabled when P` guarantee over a tool button can be tested only against live snapshots and traces, because `canRun` is opaque code. Should a tool be able to state its precondition as a closed predicate, from which its `canRun` is derived, so that the guarantee can be proved from the schema?
    - Applied from the prototype: yes, with declared writes as well (3.5). A coded check with declared reads stays as the escape.

Raised by the prototype (section 12):

19. **A real host.** Everything ran on a mock host of about 700 lines. Which path.ux slice comes first, given what 11.4 lists as needed before NodeEditor can be described?
    - A machine table has to be run and recorded by modal ToolOps, which is where path.ux's gestures live.
    - Nodes have to come from builders that need a DOM (11.1 item 10).
20. **Measured sizes, and targets that are not nodes.** A size rule needs sizes that a host measured. On a canvas the targets a finger presses most are shapes, and a shape is not a node. Do canvas elements enter the model as an anchor family that carries a size?
    - _Paint, stage 7 (N4, N9):_ the touch rules read facts that the schema does not hold: label widths, rectangles, help text and counts of screen borders. The touch spec measures these in the page and hands them to custom rules as side tables. `touch.canvas-pick-slop` reads a shape's pick area from the reader page's `shapeTargets`.
    - A list row's eye, lock, triangle and check box take a press, and so does a panel's title. None of them is a node, so no size rule read them. The builder found two such faults by reading code and in a screenshot (log M51, M52).
    - Proposed: sizes and rectangles for each state, and the parts of a row or a panel that take a press, enter the model as measured facts. Task K2 holds the part that rules need.
21. **Handlers that carry behaviour.** A behaviour the model knows only as a handler name is protected only while some row still names it, and deleting those rows passes every rule. Should a handler that changes declared state have to be a command?
    - path.ux's convention for modal gestures already commits a document change through a separate undoable op, and that op would be the command.
22. **What a profile can say.** A profile lists missing events and facts that always hold. It cannot say that typing exists while hotkeys do not, and it cannot tell a phone from a tablet with a keyboard.
    - _Paint, stage 7 (N1):_ two fingers pan and zoom the canvas, and a second finger ends a stroke. No event that a machine row can name has a second pointer. pinch.spec.ts and the touch sessions assert the result directly.
    - _Paint, stage 7 (N3):_ a phone's soft keyboard types into fields and sends no hotkeys, and a real Android keyboard often reports its keys as `Unidentified`. The `TOUCH` profile lacks every key, typed text included, so `paint.typed-value-steps` is decided by one recorded phone spec and by no session.
23. **Consistency across editors without keys.** "The same kind of route in every editor" asks for much less than "the same key in every editor". Two editors with unrelated gestures both pass it. What should a touch rule set ask for in its place?
    - _Paint, stage 7 (N10):_ the owner kept `consistent-via` and added `touch.select-all-same-place` (O5, 2026-12-20). It asks that for each action of the `Selection` protocol, one scope holds a control that every claiming editor reaches. It is a custom rule, because `consistent-via` compares kinds of route and not where a route is.
    - Proposed answer: a touch rule set asks for the same place. The rule kind would need a way to name a place, which is a scope today.
24. **Rules that count controls.** The toolbar limit counts one role. Moving two tools into a new menu costs nothing under it, although the menu's opener takes as much room as a button. Does a space budget belong among the rule kinds?
    - _Paint, stage 7 (N11):_ the owner decided that the limit of 5 tool buttons applies to the bars that are always drawn, counted for each state (O2, 2026-12-20). On 2026-12-21 they confirmed that the main bar and its context row are counted as separate rows. Together the two rows show 6 controls in one state (log M26, M59).
    - `max-controls` counts one role over a whole scope, so `touch.toolbar-fits` is a custom rule that counts what each row draws in a state. Either a row becomes a scope, or the rule kind takes a state and a part of a scope.
    - No space budget was tried.
25. **Proofs withdrawn too readily.** A proof lists every invariant that shares state with the predicates it used. The list can include an invariant the proof did not need, so a proof may be withdrawn that could have stood. Is tracking the invariants a proof really used worth its cost?
26. **Rules that conflict.** The toolbar limit and "both editors offer Select All the same way" could not both be met by the obvious fix, and the checker reported the second when the first was fixed. Should a rule set be checked for rules that no model can meet together?
    - _Paint, stage 7 (N12):_ the tool-button limit and `touch.select-all-same-place` both bear on the phone's bars. A person read both rules' findings in step 9, and the shell met both. No check for a conflict was built (task B10).

Raised by the review of 2026-12-04. The owner accepted all five findings and the direction suggested for each on 2026-12-04:

27. **The boundary between the schema and a snapshot (3.4).** Direction: the emitter reads menu and control templates as data, and content computed at runtime is `unverified`.
    - Open: which path.ux builders can be read as templates without a DOM, and what a route rule reports for a menu that a function fills.
28. **Instances of one editor (3.3).** Direction: an instance id beside the scope, and state bound once for each instance.
    - Open on the model's side: where the instance id comes from, whether it survives a saved layout, and how a rule speaks about "the other copy".
    - Pressure test: open on the host's side too. path.ux pins the context to the event's editor on some paths only (3.3), so the host has to say which instance an input and each read belong to.
29. **Protocols against rule kinds (3.7).** Direction: one general rule over a trace. Built on the mock as the rule kind `trace` (task B1).
    - Open: question 32.
30. **Soundness of refutations (section 7).** Direction: disjoint sub-kinds, and a replay of each counterexample before it is reported.
    - Open: whether a replay can run for a counterexample that names stand-in elements, which have no real value.
    - Pressure test: sharing a universe between sub-kinds also gives false proofs, wherever the proof is that some state exists (a live binding, a route, a row that can fire). The direction above covers refutations only.
31. **Trace boundaries (6.4).** Direction: the recorder states where an input ends, and a check that needs a boundary it cannot give is `unverified`.
    - Open: what the recorder does with a `canRun` answer that never settles, and whether a boundary costs a frame of delay for each recorded input.
    - Pressure test: the boundary as written ends too early, and two inputs can overlap (6.4). Open: whether the recorder serialises inputs, or records each operation with its cause and marks what it could not bound.
32. **What the `trace` rule kind should grow.** The paint app's UX review asked for four things the form cannot say (3.7): state that must change at an input, a count over a run of inputs, who took the input, and what is drawn between an input and the state after it.
    - Each is a `custom` rule today. Adding a part to the form for each would cover the review, and would also be a form fitted to one app's findings.
    - The mobile rules of the paint app (stage 7 of its integration plan) are the next findings the form has not seen.
    - _Paint, stage 7:_ every touch rule over a trace was written as code again, and none needed a count over a run of inputs or a state that must change. Two needs came up:
      - **What an input opened.** `touch.scroll-runs-nothing` asks that a scroll runs nothing, changes nothing and opens nothing. A trace state now holds its open scopes (`TraceState.openScopes`, O9, log M38), so this is data the form could read.
      - **Who took the input.** One touch rule uses it: on touch, `paint.brush-settings-undo-alike` leaves a change open when a key went to no control of the model (`panelMayJoinSteps`, M42, M56). A second, `trace.quiet-refusal`, decides nothing on touch without it, because the recorder does not say what took a tap on a disabled control (M57). The desktop's UX review, which is not a touch rule, asked for the same thing.
    - Proposed for B12: grow the form by "who took the input", which the desktop review and two touch rules want, and by "which scopes opened", which one touch rule needed. Leave the count and the required change as code until a second app asks for them. The evidence is thin (two touch rules), so the owner may prefer to wait for a second app for all four parts.

Raised by the pressure test of 2026-12-04 ([the record](2026-12-04-ux-model-pressure-test.md)):

33. **Relations across an input.** A predicate reads one state. "Adding to a selection keeps what was selected" relates the state before an input to the state after it, and so does "the committed result equals the preview". Does a predicate get terms qualified by before, after and a mark, and a set relation to go with them?
    - _Paint, stage 7:_ needed once more, and held outside the language. The touch sessions spec compares the undo stack, the tool, the radius, the shapes and the selection after a gesture that loses its finger with their values before it (log M40). `touch.press-restores-on-cancel` checks the static side only, by asking that each state a press leads to has a cancel row marked `restores`.
34. **Keyed state and keyed marks.** A tool slot remembered for each workspace and mode needs a mark for each value of a key, and undo needs marks paired last in, first out. Question 5 deferred keyed state, and section 4 lists `ToolSlot` with `keyedBy` in the shipped library. One of the two has to change.
    - _Paint, stage 7:_ no new evidence. The touch shell has no state kept for each workspace or mode, and no touch rule needed a keyed mark.
35. **What a protocol may bind.** A claim binds state and commands. `Gesture`, `Request` and a focus owner need a machine, a surface, a keymap or a focus term, and the rule kinds about machines take no subject. Does a claim bind those, and do those rule kinds take a subject?
    - _Paint, stage 7:_ no new evidence. `touch.select-all-same-place` reads a `Selection` claim's commands and nothing else, and no touch rule bound a machine or a focus term through a claim.
36. **What a trace says about itself.** A trace holds values and nothing that says a value was not recorded, or that an input's end was not reached. Both tests found `observed` and `violated` results that came from reading a missing value as unset.
    - **Decided by the owner on 2026-12-04: a trace marks its gaps.** Each recorded state says which terms it holds, and each input is marked settled or not, with what it was still waiting on. A rule that reads a missing value or an input that did not settle is `unverified`.
    - An input is settled when the tools it started have finished, the notification flush has run, and no debounce timer is pending on a declared term.
    - A scripted test may call a helper that waits until an input has settled, as `flushPathNotifications()` is used today. The recorder itself never holds an input back, because that would change the app's timing and hide a fault that two overlapping inputs cause.
    - A log of operations (each tool's start and end and each notification, with ids) is acceptable as a second debugging tool if a need for it arises. It is not planned.

37. **A key that starts a gesture.** Decided by the owner on 2026-12-05: a key never starts a machine. The key is bound in a keymap to a command, which may be a registered tool macro, and the machine has a start row on that command, written `command:<id>`. [The record of the fixes](2026-12-05-ux-model-checker-fixes.md) holds the detail. Open: how a claim binds such a command (question 35).

Questions 38 to 44, raised by the paint app's mobile rules, are in [the second questions file](2026-12-03-ux-model-language-questions-2.md).

## 10. Claims to falsify in the pressure test

The pressure test ran on 2026-12-04, as two tests that did not see each other: three agents of this project's own, and a Codex session. [the record](2026-12-04-ux-model-pressure-test.md) holds both. Each claim below ends with their verdicts.

A fresh agent, given the files of this plan and the code but not the reasoning. The grounding pass (section 11) has already answered some of these as written; each such claim carries a note. Sections 0 to 10 were revised from the prototype on 2026-12-03, and each claim below also says what the prototype did and did not show. The prototype was not a pressure test, and it ran on a mock host.

- Protocols (obligations + invariants + `implements`) are expressive enough to define Selection, Mode, Gesture and Request without engine primitives, for every behaviour in the survey.
  - Grounding: `Selection<K>` as written does not fit NodeEditor (11.1 item 7), and `Mode` as written is smaller than a real toolmode (item 12).
  - Prototype: `Selection` and three protocols of an app were written with no engine primitive. Two obligations needed a rule written as code. `Gesture` and `Request` were not written as protocols.
  - Task B1: `Mode` in its minimal form was written as a protocol, with its slot-restored invariant at the trace tier (3.7).
  - Pressure test: falsified by both tests (record C1, C2; questions 33 to 35).
- Static, snapshot and trace tiers cover the checks in section 7 without needing a fourth.
  - Grounding: Visualnovel's state fixtures were a candidate fourth. They are left out for now (question 11).
  - Prototype: three tiers were enough for two mock apps. The results needed two more values, `observed` and `waived`.
  - Pressure test: weakened by one test (three checks in section 7's table that no tier can decide, record A6), and survived the other as a sorting of evidence.
- A closed predicate language plus small machines expresses the sketch's rules and the survey's keymap layering without escaping to code.
  - Grounding: false for NodeEditor's double press (elapsed time), its click slop (distance on each axis) and its link pick (nearest within a radius). Each needs a fact the host computes.
  - Prototype: true for both mock apps, with pointer facts that the host computes and with conditional keymaps for layering. Neither app has a double press, click slop or a nearest pick.
  - Pressure test: weakened by both. The notation holds ordinary layering, the checks over it give false proofs, and path.ux's real key order differs from the stated one (record B2, B5).
- Registration-is-description can be added to path.ux's builders without breaking existing widgets, and `StdUXMeta` can emit nodes of this form. Verify against `ui_meta_tags.ts`, `ui_meta_walk.ts`, and the NodeEditor selection code.
  - Grounding: most widgets carry no tag, and builders cannot run without a DOM (11.1 items 1, 10 and 11).
  - Prototype: not tested. The mock host is not path.ux.
  - Pressure test: weakened by both. A tag can be added safely. A menu row that refuses reads as enabled through its `StdUXMeta` record, which reads a different property from the one the menu writes, and the record has no scope, role or size (record B6, D).
- Anchor families with layer and order give a total pick order for a viewport with gizmos, scene elements and widgets over it.
  - Grounding: the one 3D editor read has no such order in code (11.1 item 13).
  - Prototype: not tested.
  - Pressure test: falsified by argument in one test (record C4), since layer and order rank families and not members. The other found nothing built to test.
- Emission of a 3D editor with 100k elements stays small with families and sampling.
  - Prototype: not tested.
  - Pressure test: the schema stays small. A snapshot of 100,000 members is 1.2 million characters, because state is never sampled, and every recorded input holds all state twice (record C5, D). Sampling is not built, so one test called this falsified and the other untestable.
- A tool's `canRun` and refusal can be wrapped as `opaque(fn, {reads})` by `container.tool` with honest `reads`, and `require enabled when P` can be checked from the node's actual flag. Verify against path.ux `ToolOp.canRun`, `Refusal` and the meta walk.
  - Grounding: no tool button reads `canRun` today, and reads are observable only at the context and datapath boundary (11.1 items 1 and 3).
  - Prototype: a closed `requires` replaces the wrapper for most tools (3.5). The wrapper was used for one tool, on a mock host where every read is observable.
  - Pressure test: falsified by both. The `enabled` rule reads the command's answer and never the node's flag. In path.ux a `canRun` may read a path named by its own input, and a second refusal at `exec` is one that `canRun` never sees (record B3, D).
- An id made of a declared scope and a key for what the control does is unique within its scope and survives a rebuild, a reorder and a change of data prefix. (This replaces the earlier claim about structural ids, which grounding answered; see question 10.)
  - Prototype: a rule checks that keys are unique in a scope, and both mock apps pass it. Rebuilds, reorders and data prefixes were not tested.
  - Pressure test: a rebuild and a reorder are survived. Two families of one kind in one scope share ids and are proved unique, and path.ux's `widgetSegment` changes with the data prefix (record B7, D).
- Multi-object edit fits as a `participants` set on one mode variant, with no keyed state and no quantifier beyond the `all` form invariants already use.
  - Prototype: not tested.
  - Pressure test: falsified by both. The predicate language has no `all` form and no relation from an element to its parent (record C3).

Claims the prototype adds:

- The solver never reports a false proof. Reviews found three after its own tests passed (section 7).
  - Pressure test: falsified by both, with nine more cases (section 7, record A1, D).
- The checker never reports a violation that no real state shows. The static tier fails this today where a refutation depends on two sub-kinds being disjoint (section 7, question 30).
  - Pressure test: falsified by both, in the static tier and in the trace tier (record A2, D).
- A contract about what an input may change can be stated as a `trace` record, with no rule written as code. Task B1 showed it for five contracts, and for two of nine findings of a UX review the form was not designed from (12.4).
  - Pressure test: weakened by both. Keeping and restoring a whole term can be stated. A relation across the input, a keyed mark and paired marks cannot (questions 33, 34), and the evaluator reads missing values as evidence (question 36).
- A recorder on path.ux can give the state before and after an input, with asynchronous `canRun` answers and notifications delivered on a later frame (6.4, question 31).
  - Pressure test: weakened by both. A recorder may be possible, and the boundary the plan gave is not enough (6.4, record B4).
- A proof is withdrawn whenever evidence breaks something it rests on, for every rule kind that uses the solver.
  - Pressure test: falsified by both, in five ways (section 7, record A3, D).
- One model of a real editor can pass a desktop rule set and a touch rule set. The prototype showed it for a mock app that was reworked with that aim.
  - Pressure test: untestable for a real editor. One test weakened the mock result: the move to touch can lower a demand without saying so, and the reworked app changed its desktop behaviour with no desktop rule noticing (record C6).
  - Paint, stage 7: partly true for a real app. One model describes both shells, except that the touch shell's model has `paint.discard_and_new()` and `paint.keep_unsaved()` and the desktop's has not (log M54, question 43). No touch view has a violated finding, and every desktop view stayed unchanged except where the log explains it. Three touch rules skipped 38 of 124 controls without saying so until a reviewer found it (log M55), so a pass did not mean that every control was tested.
- A machine table can be both run and recorded by path.ux's modal ToolOps.
  - Pressure test: survived for a minimal adapter that the Codex test ran through a real modal ToolOp. Still open: the press happens before the op exists, nothing times a `hold`, and a commit is sent with its promise dropped (record B8).
- Coverage by declaration leaves nothing unseen that changes declared state, given a trace that exercises it.
  - Pressure test: falsified by both (record A5, D).
