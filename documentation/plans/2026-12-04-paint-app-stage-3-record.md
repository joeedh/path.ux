# Paint app: record of stage 3

Status: **record, kept as the stage goes.** Date: 2026-12-04. Part of [the integration plan](2026-12-04-paint-app-integration.md), split from it to keep that file under 35 KB.

The builder stopped for review after milestones 3 and 6. Agents with fresh context did each review, and all were held to the reading ban.

## The review stop after milestone 3

Two agents with fresh context read the branch `paint-app` at `f3787906`, one the library and tooling changes and one the app. Both were held to the reading ban.

- Typecheck, 1475 unit tests, eslint and the 12 Playwright specs of the app pass. Undo and redo were traced for every op and found right.
- The fix list went to the builder: 11 items in the app and 12 in the library. The worst are a save that can overwrite the wrong file, a failed write that is hidden, and a Space key that stays held.
- The builder fixed the list in ten commits, `2bdddc0d` to `aaac6d04`. The planning session ran typecheck and the unit tests at that tip, and 1497 tests pass.
- Two changes went to the owner.
  - **A refused hotkey shows a warning in every app** (decided). The warning stays, and `HotKey` gets an `ignoreRefusal` field that sends the refusal to the console. Nothing sets the field yet, so the repeated warning below still happens in the app.
  - **The merged `saveFilesInJSON` flag** could change another app's file format or extension (decided). A file now loads in either format whatever the flag says, and `start()` warns when the two flags disagree. Saves still follow the flag.
  - On the way the builder found that `app.save` failed in any app with JSON on, because no platform's `writeFile` accepts the object that `saveFile` returns. That is fixed.
- The session's transcripts are in `paint/artifacts/transcripts/2026-12-04-milestone-3` in the builder's worktree. They move to the main checkout when the branch lands.
- **Faults in the UX that the code review found.** Stage 4 checks whether a rule can state each one.
  - The canvas kept treating Space as held after a pan, because the pan op took the key-up. The next drag panned and painted nothing.
  - The mode's hotkeys did nothing with the pointer over the Layers editor.
  - The command that adds a raster layer had menu rows and no hotkey, against the design.
  - A refused hotkey repeats its warning for as long as the key is held.
  - The wheel zoom changed the view without a command.

## The review stop after milestone 6

The builder reported all six milestones done at `f683ec0d`. Three agents with fresh context reviewed that commit, all held to the reading ban.

- Typecheck, 1576 unit tests, eslint and 25 Playwright specs of the app pass. Undo and redo were traced for every new op and hold. The blur brush, paste and the file round trip came out clean.
- **The worst fault:** opening a file that the app refuses makes that file the remembered one, so the next save writes the document over it. The fix for the stale remembered file after milestone 3 brought it in.
- The fix list went to the builder: 10 items in the app and 13 in the library. Rule 4 is the one code rule with breaches.
- **The UX review is [a record of its own](2026-12-04-paint-app-ux-review.md)** with 46 findings. The builder has not been sent it, and nothing in it is fixed before stage 4 writes its rules.
- The transcripts are in `paint/artifacts/transcripts/2026-12-04-milestone-6` in the builder's worktree.
- The builder fixed the list in nine commits, `9204a8bc` to `cbdc321a`. The planning session ran typecheck and the unit tests at that tip, and 1606 tests pass. It read the fix for the worst fault and its test.
- Left and recorded in section 9 of the implementation plan:
  - `Container`, `UIBase` and `Screen` are invariant in their context type, so two kinds of cast stay in the app. Making them covariant touches every widget.
  - `layer.add`, `brush.add` and `paint.export_png` have no `canRun` and are recorded as never refused.
  - A modal op cancelled behind another op keeps its preview. No safe general fix was found, and the tool system's documentation now says so.
- **The owner tried the file dialogs by hand in Electron** on 2026-12-04, at `cbdc321a`, and they work. NW.js and the browser have not been tried by hand. The builder's tests cover both with the native dialog stood in.
