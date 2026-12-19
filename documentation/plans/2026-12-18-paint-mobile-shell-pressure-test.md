# Pressure test of the touch shell plan

The findings behind the PT numbers in [the plan](2026-12-18-paint-mobile-shell.md).

A fresh-context agent tested the plan against the code on 2026-12-18. Each finding was checked
against the source before it was taken.

| #   | Finding                                                             | Verdict  | Where it landed                                                                                                                            |
| --- | ------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Headerless areas leave notices nowhere to show                      | changed  | Noteframe in `PhoneTopBar`; stage 4 test. Paint's refusals were never affected: its own reporter writes the status line                    |
| 2   | `NO_HEADER` and `commandRow` must be set before init                | accepted | L1 `setNoHeader`; L2 `flag` and `configure`; stage 4 and 5                                                                                 |
| 3   | L2's geometry and chrome do not fit the mockups                     | accepted | L2 `bottomInset`, head container, Escape hides                                                                                             |
| 4   | lint:check cannot pass with 5 prose findings                        | changed  | Gate restated in the ground rules; the 5 are not fixed                                                                                     |
| 5   | New phone specs also run in the chromium project                    | accepted | Ground rules: the slider spec's `test.use` pattern                                                                                         |
| 6   | The route test cannot pass with no exceptions as written            | accepted | Stage 8: two route kinds, opening steps, `REPLACED` and closures skipped                                                                   |
| 7   | Stage 4's unit test needs a whole paint screen                      | accepted | Stage 3 corrected; stage 4 round trips in the page                                                                                         |
| 8   | Stage 6's test reads gitignored generated/                          | accepted | Live `PaintAppState().api`                                                                                                                 |
| 9   | The keyboard stub is vitest only                                    | accepted | Stage 5: vitest on `scrollAboveKeyboard`, plus the phone                                                                                   |
| 10  | Copies between shells                                               | accepted | Shared helpers table; mode_controls.ts; More from commands.ts; one route per kind of control; L3 serves the uxadapter                      |
| 11  | "Shared, unchanged" was false; "Edit in Properties" needs a tab API | accepted | The edited-files table; `showTab` in the boundary and stage 7                                                                              |
| 12  | Hidden behaviour changes in L2; L7 in the submodule                 | changed  | Only hidden sheets are skipped, so no existing area changes; theme keys fall back; L7 may be a submodule commit                            |
| 13  | Stage order                                                         | accepted | Order section                                                                                                                              |
| 14  | FrameManager.ts and ScreenArea.ts are over 35 KB                    | accepted | Library rules; sheet_area.ts; design Q17                                                                                                   |
| 15  | Paint cannot import `makePopupArea`                                 | accepted | L2 through `screen.popupArea`; `PopupAreaArgs` exported as a type                                                                          |
| 16  | The bars would build headers with help pickers                      | accepted | Bar flags and fixed heights                                                                                                                |
| 17  | Notes cannot live in string rows                                    | accepted | `COMMAND_NOTES`; L3 takes the table                                                                                                        |
| 18  | Rename is a closure                                                 | accepted | Stated exception in the boundary                                                                                                           |
| 19  | L8's fallback was undesigned                                        | accepted | No fallback; stage 6's test depends on L8                                                                                                  |
| 20  | Smaller points                                                      | accepted | Disabled-with-reason controls; `registerUndoRedo`; boundary terms; L6 `suggestedName`; the `untitled.pxpaint` name; Q14 on `doScreen` only |

No finding was rejected.
