# Paint app stage 4: what the pressure test changed

- This belongs to [the stage 4 plan](2026-12-05-paint-app-stage-4.md), and the section numbers below are that plan's.
  A fresh agent read the first draft against the app, the library and the checker on 2026-12-05.

- **Commands have arguments.** The draft took a toolpath for a command. O5 and the first tasks of step 4.2 are new.
- **Section 2 described a cleaner app.** Six facts were wrong or missing: controls with raw handlers, bound widgets that write with no command, state with no datapath, a key outside any keymap, five more asynchronous commands, and which canvas the context names.
- **The recorder cannot see when an input ends with what the library offers.** O6 and the wider definition in step 4.6 are new.
- **`revision` never goes back.** The check that a cancel restores it could not pass. O7's pixel hash is new.
- **The draft's D1 did not fit.** A false `when` lets a press fall through, and the app consumes it. The choice of op is made before any op exists. The stroke is on the toolstack from the press. D1 is rewritten.
- **D4 has a count.** The pressure test read every `canRun` and sorted them, and D4 now gives its numbers.
- **The key order is a small change**, and three of the draft's worries about it were unfounded.
- **Controls are not all built at once.** D11 is new.
- **Five acceptance checks could not fail**, and one named a check that does not exist. Section 7 is rewritten.
- **The table in step 4.9** had six rows that depended on something no step built.
- **The review's scripts cannot be replayed.** Step 4.7 writes new sessions.
- **The steps are reordered into two slices**, after the pressure test's smaller first slice. D12 is new.
- **O3's folder** moved beside `scripts/uxmodel/`, to keep that folder free of imports.
