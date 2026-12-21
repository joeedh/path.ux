# UX model language: open questions 38 to 44

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.

- This file continues section 9. Questions 1 to 37 and section 10 are in [the first questions file](2026-12-03-ux-model-language-questions.md), which is close to the size limit.
- The questions below were raised by the paint app's mobile rules (stage 7 of [the integration plan](2026-12-04-paint-app-integration.md)), and were written in on 2026-12-21.
- N and a number refer to [the stage 7 language record](2026-12-20-paint-stage-7-unsaid.md), and M and a number to the stage 7 change log ([part one](2026-12-20-paint-stage-7-log.md), [part two](2026-12-20-paint-stage-7-log-2.md)).
- The record's other entries were added to the questions they bear on: N1 and N3 to question 22, N4 and N9 to question 20, N7 to question 14, N8 to question 13, N10 to question 23, N11 to question 24 and N12 to question 26.

## 9. Open questions, continued

38. **Back, and the order in which open things close (N2).** Android's Back closes the sheet or popup that was opened last, and leaves the app when none is open. The language has no Back event, and nothing in a trace or a schema says in what order open scopes close.
    - Held by phone_back.spec.ts.
    - `TraceState.openScopes` (log M38) says which scopes are open in a state. It does not say which was opened last.
    - Open: whether Back is an event of the `TOUCH` profile, and whether a rule over a trace can ask that Back closes the scope opened last.
39. **Where a popup stands against what it acts on (N5).** More opens below the selected shapes, so that they stay in view. The language has no geometry between a popup and its subject.
    - Held by phone_actions.spec.ts.
    - Open: whether a popup's rectangle and its subject's bounds become measured facts, as sizes are (question 20).
40. **A hold's duration, and a menu that does not change while it is open (N6).** Holding the tool tile, or dragging from it, opens a ring of tools, and the ring does not change while it is open. A row can name `hold`, and nothing says how long a hold lasts or that a menu's rows stay fixed while it is open.
    - Held by marking_menu.spec.ts.
    - The pressure test found that nothing times a `hold` (section 10, the claim about modal ToolOps). This is the same gap, seen in a real shell.
    - Open: whether a hold carries a duration that the host declares, and whether "the rows do not change while the scope is open" is a trace rule over `openScopes`.
41. **A profile that names an app's own facts (N13).** Touch has one button and no modifier keys. paint declares its button, Shift and Space facts itself, with values that the library's `Pointer` facts do not have.
    - `paintTouch` in playwright/paint/uxmodel_rules_touch.ts states the profile's assumptions again about paint's own facts. With the library's `TOUCH` alone, a row that needs the middle button was counted as one that a finger can take.
    - Proposed: a profile names roles such as "the middle button" or "a modifier key", and an app maps each role to its own fact.
    - Open: whether the mapping belongs in the app's declarations or in the claim of a protocol.
42. **Parts of a shell that are not editors (N14).** A popup that the app draws, a row inside a bar and the head of a sheet are not editors, and the adapter found controls by editor.
    - The model language needed nothing new. A scope of kind `popup` with a `parent`, and `opens` on a node, describe all of it.
    - The reading needed a declaration. `Declarations.shell` (scripts/uxadapter/types.ts) names each such part with a selector, its kind and its parent, and a control that opens one says so in its meta tag (log M24, M27).
    - Open: whether the library's sheets, popups and bars should report their own scope, so that an app does not name each part with a selector.
43. **What a popup was opened for (N15).** One question asks before New and before Open, and its discard button runs a different command in each case.
    - Held by nothing. The model holds the question as it is before New. The desktop has the same gap, since its question is not modelled at all (F23), and `paint.discard_and_open` stays on both lists of commands without a route.
    - This is one of the two places where the models of the two shells differ. The touch shell's model has `paint.discard_and_new()` and `paint.keep_unsaved()`, and the desktop's has not (log M54).
    - Proposed: a popup has a value of its own, set by the control that opened it, and its rows may depend on that value.
44. **A panel that serves controls in many scopes (N16).** A slider on touch opens a panel with a ruler, two buttons and a text box. One panel serves every slider, in whatever bar or sheet the slider stands.
    - Held by nothing in the model. A scope has one parent, so a panel that opens from a dozen controls in five scopes has no parent that is right. Its controls are not in the model, and a value typed there reaches a trace as keys with no field.
    - slider_popup.spec.ts compares the value and the undo stack by itself.
    - Decided by the owner on 2026-12-21: the panel makes one undo step of everything done in it, a drag, a press of a button and a typed number together (log M59). The settlement of `paint.brush-settings-undo-alike` in log M56 leaves that step open for the checker.
    - Proposed: a part may be declared as belonging to a kind of control, and not to a scope. The panel's controls would then be nodes, and the typed number would have a field.
