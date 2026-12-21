# What the language could not say: paint's mobile rules (stage 7)

- Record of [the stage 7 plan](2026-12-20-paint-stage-7-mobile-rules.md), kept while the stage runs.
  Stage 8 folds it into the language plan and the task list.
- Each entry names what the shell does, how this stage holds it instead, and the language question
  it bears on. LQ and a number refer to
  [the questions file](2026-12-03-ux-model-language-questions.md); "new" means no question covers it.

## Known when the stage started

### N1. A gesture with two fingers

- **The shell:** two fingers pan and zoom the canvas, and a second finger ends a stroke in progress.
- **Held by:** playwright/paint/pinch.spec.ts and the touch sessions of step 8, which assert the
  result directly.
- **Bears on:** LQ22. No event a machine row can name has a second pointer.

### N2. Android's Back

- **The shell:** Back closes the sheet or popup opened last, and leaves the app when none is open.
- **Held by:** phone_back.spec.ts.
- **Bears on:** new. The language has no Back event and no order in which open things close.

### N3. Typing without hotkeys

- **The shell:** a phone has a soft keyboard, which types into fields and sends no hotkeys. A real
  Android keyboard often reports its keys as `Unidentified`.
- **Held by:** `paint.typed-value-steps`, which one recorded phone spec decides. The session that types
  a radius decides nothing, since the slider's panel is not in the model (N16).
- **Bears on:** LQ22. The `TOUCH` profile lacks every key, typed text included.

### N4. Text cut short, and other facts of the side tables

- **The shell:** a control's name may be cut by its box.
- **Held by:** custom rules over side tables that the touch spec measures in the page: label widths,
  rectangles, help text and chrome counts.
- **Bears on:** LQ20. Sizes are the only measured fact the schema holds.

### N5. A popup that leaves in view what it acts on

- **The shell:** More opens below the selected shapes, so they stay visible.
- **Held by:** phone_actions.spec.ts.
- **Bears on:** new. The language has no geometry between a popup and its subject.

### N6. A marking menu's layout and its hold time

- **The shell:** holding the tool tile, or dragging from it, opens a ring of tools. The ring does not
  change while it is open.
- **Held by:** marking_menu.spec.ts.
- **Bears on:** new. A row can name `hold`, and nothing says how long a hold is or that a menu's rows
  stay fixed while it is open.

### N7. Controls that open a container and run no command

- **The shell:** the Tool tile, the sheet tiles, More and the Commands button run plain callbacks.
- **Held by:** a tag on each control, from step 6 on.
- **Bears on:** LQ14.

### N8. State with no datapath

- **The shell:** the command sheet's search text and scroll position have no datapath, the user's
  pinned commands have none, and `phone.sheet` is read-only with no control bound to it.
- **Held by:** phone_commands.spec.ts and phone_sheets.spec.ts.
- **Bears on:** LQ13.

### N9. Targets on the canvas that are not nodes

- **The shell:** a finger picks a shape on the canvas.
- **Also:** the eye, the lock, the triangle and the check box in a list's row, and a panel's title, take
  a press and are no nodes either. No rule reads their size (log M51 and M52).
- **Held by:** `touch.canvas-pick-slop`, over the reader page's `shapeTargets`.
- **Bears on:** LQ20.

### N10. The same place in every editor

- **The shell:** Select All and Select None are reached from the same lists in each editor.
- **Held by:** `touch.select-all-same-place`, a custom rule.
- **Bears on:** LQ23. `consistent-via` compares kinds of route and not where they are.

### N11. A limit that counts controls in one row

- **The shell:** the main bar has two rows, and the upper one shows either the tool's settings or the
  selection's actions.
- **Held by:** `touch.toolbar-fits` as a custom rule that counts what each row draws in a state.
- **Bears on:** LQ24. `max-controls` counts one role over a whole scope.

### N12. Rules that pull against each other

- **The shell:** the limit on tool buttons and "Select All in the same place" both bear on the bars.
- **Held by:** a person reading both rules' findings in step 9.
- **Bears on:** LQ26.

## Found during the stage

### N13. A profile's assumptions name the library's own facts

- **The shell:** touch has one button and no modifier keys. Paint declares its button, Shift and
  Space facts itself, with values the library's `Pointer` facts do not have.
- **Held by:** `paintTouch` in playwright/paint/uxmodel_rules_touch.ts, which states the profile's
  assumptions again about paint's facts. With the library's `TOUCH` alone, a row that needs the
  middle button counted as one a finger can take.
- **Bears on:** new. A profile could name a role that the app maps to its own fact.

### N14. What holds a control, where no editor does

- **The shell:** a popup the app draws, a row inside a bar, and the head of a sheet are not editors,
  and the adapter found controls by editor.
- **Held by:** `Declarations.shell` (scripts/uxadapter/types.ts), where the app names each such part
  with a selector, its kind and its parent. A control that opens one says so in its meta tag.
- **Bears on:** new. The model language needed nothing: a scope of kind `popup` with a `parent`, and
  `opens` on a node, say it all. Only the reading needed a declaration.

### N15. What a popup was opened for

- **The shell:** one question asks before New and before Open, and its discard button runs a
  different command in each case.
- **Held by:** nothing. The model holds the question as it is before New. The desktop has the same gap, since its question
  is not modelled at all (F23), and `paint.discard_and_open` stays on both lists of commands without
  a route.
- **Bears on:** new. A popup would need a value of its own, set by the control that opened it.

### N16. A panel that floats over any control

- **The shell:** a slider on touch opens a panel with a ruler, two buttons and a text box. One panel
  serves every slider, in whatever bar or sheet it stands.
- **Held by:** nothing. A scope has one parent, so a panel that opens from a dozen controls in five
  scopes has none that is right. Its controls are not in the model, and a value typed there reaches a
  trace as keys without a field. The spec compares the value and the undo stack by itself.
- **Bears on:** new. A part could be declared as belonging to a control's kind and not to a scope.

## What the stage added to the model and its adapter

- `Declarations.shell` and any `UXToolMeta` tag as an opener (N14, log M24).
- `TraceState.openScopes`, the scopes open in a state of a trace (O9, log M38). It is optional, so older
  traces still read.
- `borderDrawn` leaves out a screen border hidden by `visibility` (log M39). It changes the count of
  chrome alone.
- `Declarations.controlWrites` takes a control that opens something (log M41).
