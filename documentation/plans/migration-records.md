# Migration records

A migration record is a document, tied to a commit range on `master`, that tells a
consumer pinned to an older path.ux commit what changed for them and how to move. This
plan adds the directory that holds them, the tool that checks and composes them, the
authoring rule that makes them part of every plan, and the consumer-side step that reads
them.

## Context

- path.ux is consumed by four superprojects, every one of them as a git submodule pin:
  `visualnovel` (`vendor/path.ux`), `webgl-app-framework` (`scripts/path.ux`),
  `fairmotion` (`src/path.ux`) and `noise_fractal_stuff` (`app/path.ux`). On 2026-12-23,
  against `fb9c959a`:
  - `webgl-app-framework` pins `6d174730` (2026-12-02), 613 first-parent commits behind.
  - `visualnovel` pins `c91767d7`, which is not on `master`. It is one commit on
    `origin/visualnovel-pin` above `a08be953`, which is 603 behind.
  - `fairmotion` (988 behind) and `noise_fractal_stuff` (1048 behind) pin commits older
    than the barrel fixture.
- Consumers import deep module paths far more than the barrel. `webgl-app-framework` has
  133 imports of `path.ux/scripts/pathux` and about 220 of `path.ux/scripts/<module>/…`
  (`util`, `path-controller`, `core`, `widgets`, `screen`); `fairmotion` is similar.
  `package.json`'s `./*` export exists for exactly this. A module split, move or rename
  is therefore a consumer-visible change even when the barrel is untouched.
- Large structural changes are planned (the UX language work; a rewrite of `ToolProperty`
  and `ToolOp`). Without a record of what each change means to a consumer, bringing a
  pinned consumer forward means an agent reading a diff of hundreds of commits and
  guessing.
- `ToolProperty` and `ToolOp` live in `scripts/path-controller`, a submodule of path.ux.
  Consumers reach it only through path.ux's gitlink, so records live in path.ux and a
  record's range includes the path-controller bump it depends on.
- `tests/fixtures/barrel-surface.json` (since `7f252764`, 2026-09-09) is a committed
  snapshot of every name the `pathux` barrel exports, split into values and types, and
  `tests/barrelSurface.test.ts` fails when the barrel drifts from it. Reading that file
  with `git show` at any two commits is therefore an exact, zero-cost oracle for
  name-level API change, for every commit since the fixture landed.
  Between `7f252764` and `fb9c959a` (758 first-parent commits) it shows 96 names added
  (42 values, 54 types), the value `RichEditor` removed, and `Refusal` moved from a type
  to a value.
- Most surface changes only add. Between `60a2605c` (2026-09-19) and `fb9c959a`, 678
  commits, 18 of them changed the barrel and none removed a name. Two commits removed
  files under `scripts/`: `f2ffa13f` (`core/ui_visualviewport.ts`) and `78098d5a`
  (`widgets/tab_theme.ts`, `widgets/tab_touch.ts`, both added three days earlier). No
  file was removed from `path-controller`. The 18 changes came from many small plans
  whose work overlapped in time.
- `paint/` imports the library the way a consumer does, and it and `playwright/host/` are
  what use the public surface inside this repo (`example/`, which did so before, was
  deleted in `fdaee552`). A diff of the two over a record's range is a seed for the
  mechanical-rewrite part of the record.
- `master` is linear from the `## Git history` section of `CLAUDE.md` onward, which landed
  with this plan in `96a36bb9`. Existing merge commits stay (33 of them, one inside the
  fixture window), so ranges are read along a first-parent line.
- Plans already carry their own lifecycle (`documentation/plans/`, pressure test on
  creation, status tracked in the file). A record hooks onto that lifecycle rather than
  adding a new one.

## Goals

- A consumer's agent, given `old = gitlink` and `new = target`, gets the ordered list of
  records that intersect the range and a report of where each one touches the consumer's
  tree, without reading path.ux's git history.
- A plan that removes something from the public surface cannot land on `master` without a
  record, and one that adds a name cannot land without an entry in `additions.md`: the
  lint says so, on the commit that makes the change.
- Plans that only add to the surface can land side by side, in any order.
- The record is written by the agent implementing the plan, at the moment it knows why
  each change was made, and from the consumer's perspective.

## Non-goals

- Executable codemods. The front matter and search patterns carry the machine-readable
  part; rewrites stay prose until a pattern has recurred often enough to be worth code.
- Records for history before `6d174730`. A consumer pinned earlier than that bumps to
  `6d174730` the old way first. `plan` still prints exact deltas back to `7f252764`, where
  the fixture starts.
- Records in `path-controller` itself. Nothing pins it directly today; if something does,
  the same design applies there.
- Signature-level API diffs. See "What `check` cannot catch".

## Design

### Where a record lives

- `documentation/migrations/<plan-name>.md`, one per plan that makes a structural change
  (defined below) to any consumer-visible surface. The name matches the plan file's name
  in `documentation/plans/`.
- `documentation/migrations/additions.md`, one standing file that lists every name added
  to the barrel outside a record.
- A multi-stage plan whose stages land on `master` separately gets one record with a
  sub-section per stage that changed the surface, in landing order. A consumer bumps across
  a whole plan far more often than across one stage, and one record composes more cheaply
  than five.
- `documentation/migrations/README.md` holds the record template and one paragraph on how
  to read the directory. `documentation/index.md` links to it.
- There is no committed manifest. Every SHA a record is tied to is derived from the
  record file's own git history (below), so a committed list of SHAs would go stale on
  every rebase. `plan` and `check` build the manifest in memory from the records at the
  commit they are reading.

### Additions and structural changes

- A barrel name can mean a value, a type, or both (a class is both). An **addition** is a new
  name, or a name that gains a meaning and keeps the one it had. Code that compiled before
  still compiles.
- A **structural change** is everything else a consumer can see:
  - a barrel name removed, or one that loses its value or its type meaning;
  - a file under `scripts/` deleted or renamed;
  - an export moved out of a file that still exists, which breaks a deep import of it;
  - any `behaviour`, `dom`, `theme` or `struct` change that existing consumer code can
    notice.
- `tests/fixtures/barrel-surface.json` lists a class under `values` only, so today a class
  that becomes a plain `const`, or an interface that becomes one, does not show as a loss.
  Stage 1 changes the fixture to list a name under both headings when it has both meanings,
  and marks the new format with `"version": 2`. The tool
  compares meanings. A version 1 fixture says nothing about whether a value is also a type,
  so the tool does not report a type meaning that only a version 1 side leaves open.
- A new file under `scripts/` needs neither a record nor an entry. The barrel is what
  announces a new feature.

An addition gets an entry in `additions.md` in the commit that adds the name. The file is
never opened or closed and has no range, so any number of plans can add to it at once:

```markdown
- `CommandSheet` — an app's commands as a list for a finger.
- `MarkingMenu`, `MarkingMenuOp`, `MarkingSlot` — a fan of commands around a button.
```

- Only a new name needs an entry. A name that gains a meaning does not.
- An entry is one list item: one or more backticked names before the first dash, then one
  or two sentences on what they are for. `check` and `plan` read the names from that
  position only.
- Every name in the file is in the barrel at the commit being read. A record that removes
  a name deletes the name's entry in the same commit.
- An addition made by the plan whose record is open belongs in that record. Another plan
  that lands an addition while the record is open still adds its own entry.

A structural change that fits in one commit can add its record already closed in that
commit. `base` is then the commit's parent and `result` is the commit itself. This is the
form a file split or a small behaviour fix uses. Such a change often has no plan, so its
record leaves out the `plan` field and is named for the change.

### A record's range is derived, not written

A record carries no SHAs. Its range comes from the history of the file itself:

- `base` is the first-parent parent of the commit that added the record file
  (`git log --diff-filter=A --format=%H -- documentation/migrations/<name>.md`).
- A record is **open** while its front matter says `"status": "open"`, and **closed**
  once a commit flips it to `"closed"`. `result` is that closing commit, inclusive, so the
  closing commit may also carry the plan's last code change.
- The **epoch** is the first-parent parent of the commit that added
  `documentation/migrations/README.md`, found the same way. Nothing hand-copies a SHA.
- Two kinds of record write their range down instead, in explicit `base` and `result`
  fields: `pre-epoch`, and a **repair record** for a structural change that reached
  `origin/master` without one. A repair record carries `"repair": true`, and `check` accepts
  it only when both SHAs are ancestors of `origin/master`, so that no rebase can change
  them. Its range splits the gap it falls in.
- Every SHA is resolved on the first-parent line of whatever commit the tool is reading
  (`--first-parent HEAD` in `check`, `--first-parent <to>` in `plan`), never the `master`
  ref, so the tool means the same thing on a feature branch, after rebase-landing, and in
  a consumer's detached submodule checkout that has no local `master`.

This is what makes the design survive the landing rule: a branch is rebased before it
lands, every SHA on it changes, and a record that named its own base would be wrong the
moment it landed. A record that is _added_ by a commit moves with that commit.

### Opening and closing

- A plan opens its record — commits the file with `"status": "open"` and the front
  matter filled in — in or before the first commit that changes a surface. The prose
  sections may be stubs at that point; the front matter may not.
- The plan's last stage closes it: fills in the prose, pastes in the generated **Barrel
  delta** and **Module delta** sections, flips `status`.
- At most one record is open at a time, and a one-commit record cannot land while another
  record is open. `pre-epoch` and repair records are exempt, because their ranges do not
  depend on when they land. Two plans that both make structural changes land sequentially, not
  interleaved. This is a real constraint on the workflow and is stated in `CLAUDE.md` so a
  reviewer of the next plan knows it. Additions are not subject to it.

### Surfaces

A record names which of these it changes. The tool verifies the first two; the rest are
the author's declaration, and the pressure-test reviewer's job to doubt.

- `api` — names reachable from the `pathux` barrel. Verified against the fixture.
- `modules` — files under `scripts/` that were deleted or renamed, which is what a
  consumer's deep import breaks on. Verified in two parts, because a diff in path.ux shows
  the `path-controller` submodule only as a changed gitlink:
  - `git diff --name-status --diff-filter=DR <base> <result> -- scripts/` in path.ux;
  - the same diff inside `scripts/path-controller`, between the gitlinks that
    `git ls-tree <base>` and `git ls-tree <result>` report, with each path prefixed by
    `scripts/path-controller/`.
- `behaviour` — same signature, different semantics ("type ids can no longer be ORed").
- `dom` — element structure, custom-element tag names and CSS class names a consumer's
  stylesheet or `querySelector` can reach.
- `theme` — theme keys and their meaning. `buildtools/gen-themes.mjs` output is a
  candidate oracle later; not verified in this plan.
- `struct` — nstructjs STRUCT scripts for anything a consumer's save file can contain. The
  record says whether files written before the change still load, and if so through what.

### Record shape

The file opens with a fenced `json` block, then a fixed set of headings. The fenced
block is the machine-readable part. `JSON.parse` reads it, and the tool never writes it, so
`pnpm run format` alone decides its layout.

````markdown
```json
{
  "name"    : "property-type-descriptors",
  "plan"    : "documentation/plans/property-type-descriptors.md",
  "status"  : "open",
  "surfaces": ["api", "modules", "behaviour"],
  "searches": ["PropTypes\\.", "\\.PROP_TYPE_ID\\b", "getClass\\("],
  "shims"   : [{ "name": "PropTypes", "until": "unscheduled" }]
}
```
````

- `searches` are regular expressions in the dialect JavaScript and `git grep -E` share.
  They double as the applicability test: a consumer tree that matches none of them is not
  affected by the record, and the tool says so. A `modules` record seeds them from the
  deleted and renamed paths.
- `shims[].until` names the record that removes the shim, or `"unscheduled"`.
- Names added and removed are not in the front matter. They are derivable from the
  delta, and state that is derivable is state `check` would otherwise have to police.

Headings, in order. Any that does not apply is kept, with one line saying so, so a reader
knows it was considered rather than forgotten.

- **Barrel delta** — a fenced `text` block generated by `migration barrel-diff` and
  pasted in verbatim: names added, names removed, split into values and types. Prettier
  leaves a fenced block alone, and `check` requires it to equal a regeneration. The author
  annotates below it, never edits it.
- **Module delta** — the same, for `scripts/` files deleted or renamed in the range, with
  the rename target where git detected one.
- **What changed** — the change as a consumer sees it, in one paragraph per change.
  OLD/NEW pairs for anything with a direct replacement.
- **Mechanical rewrites** — the substitutions that can be done without reading the
  surrounding code, as a list of `from` → `to`.
  `git diff <base> <result> -- paint/ playwright/host/` is the seed.
- **Semantic changes** — what a rewrite cannot express: an invariant that stopped
  holding, a call that now does something different, an ordering that changed.
- **Save files** — present when `struct` is a surface: what an old file contains, whether
  it loads, what it becomes.
- **Compatibility** — every shim the range introduces, what it papers over, and which
  record removes it. Removed shims from earlier records are listed here too, so a consumer
  leaning on one finds out from the record that took it away.
- **Validation** — the commands a consumer runs to know it is done, and the searches that
  must come back empty.

The record is written from the consumer's perspective. It records what the changes mean
to code that uses path.ux, not a summary of the implementation diff. A record that reads
like a commit message is sent back.

### The tool: `buildtools/migration.mjs`

The script holds the command line, and the modules beside it in `buildtools/migration/` do the
work: `history.mjs` reads git, `delta.mjs` builds the two delta blocks, `records.mjs` derives the
ranges, `check.mjs` holds the rules and `plan.mjs` writes the consumer's document.

Plain `node`, no dependencies beyond `node:` and `git`. Every subcommand takes
`--root <dir>` (default: the repo containing the script) so the tests can point it at a
throwaway repository.

- `barrel-diff <a> [<b>]` — reads `tests/fixtures/barrel-surface.json` at `a` and at `b`
  (default: the working tree, so an author closing a record can diff against the commit
  they are about to make) and prints the fenced block the record pastes in. Refuses when
  `a` predates the fixture.
- `module-diff <a> [<b>]` — the same for `scripts/` deletions and renames, in path.ux and
  in `scripts/path-controller`. It passes `-M` to git itself, so the result does not depend
  on the user's `diff.renames` setting.
- `manifest` — resolves every record's `base`, `result` and `status` from the file
  history along `--first-parent HEAD`, and prints them as JSON. `check` and `plan` call
  it; nobody commits its output. `README.md` and `additions.md` are not records and are
  skipped by name.
- Every subcommand that reads history needs all of it, in path.ux and in the submodule. In
  a shallow clone (`git rev-parse --is-shallow-repository`), or when the submodule is not
  initialised or lacks a commit that a gitlink names, the tool exits non-zero and prints
  the command that fixes it. It does not skip the check, because a skipped check would read
  as a pass.
  - For a missing gitlink the command is
    `git -C scripts/path-controller fetch origin <sha>`. `git submodule update` fetches only
    the current one. A gitlink has to be on a pushed `path-controller` branch before
    `master` is pushed. Two older ones, `6942b396` and `d01562a9`, are on no branch there,
    and both predate the epoch.
  - Before any command in the submodule the tool compares `git rev-parse --show-toplevel`
    with the path it expects. In an uninitialised submodule, git would otherwise answer from
    path.ux without an error.
- `check` — the enforcement, run from `lint:check`. It treats the working tree, with the
  submodule's checked-out commit, as one more commit on top of `HEAD`, so running it before
  a commit reports what that commit would break. Where the rules below say `HEAD`, they mean
  that last state:
  - every record's fenced block parses, and its plan file exists when it names one;
  - `base` and `result` are on the first-parent line and `base` is an ancestor of
    `result`; ranges do not overlap; at most one record is open;
  - a closed record's **Barrel delta** and **Module delta** equal a regeneration over its
    range;
  - nothing is lost across a gap. The gaps run from the epoch to the first `base`, from
    each `result` to the next `base`, and from the last `result` (or the epoch, when there
    are no records) to `HEAD`. When a record is open, the last gap ends at that record's
    `base` and the open range is exempt. Every barrel name present at any first-parent
    commit of a gap is still present at the gap's end with every meaning it had. Every file under `scripts/` that existed at any commit
    of the gap still exists at its end, in path.ux and in `path-controller`;
  - every name added in a gap and in the barrel from then until `HEAD` has an entry in
    `additions.md`, and every name in `additions.md` is in the barrel at `HEAD`.

  The gap rule makes a record mandatory for a removal, and it is sound at every commit of
  a plan: a removal with no open record is inside a gap, and it fails on the commit that
  introduces it. It cannot be laundered by a later record, because the gap before that
  record is checked too. Comparing only the two ends of a gap would miss a name that was
  added and then removed inside it, which a consumer pinned between the two commits has
  lost.

  While a gap is still open, restoring what was removed makes the check pass again. Once
  the next record has opened, the gap's end is fixed and restoring no longer helps. If the
  removal has been published by then, a repair record covers it. If it has not, the branch
  is fixed before it lands.

  The walk is cheap. The barrel is read only at commits that touch the fixture, and the
  submodule only at the gitlinks the gap names. Run by hand over
  `60a2605c..fb9c959a` on 2026-12-23, it reported no lost name and the three files named in
  Context.

- `plan <from> <to> [consumer-dir]` — the consumer's entry point, run with the submodule
  checked out at `<to>` so the tool and the records are in the working tree:
  - resolves `from` to the nearest commit on `<to>`'s first-parent line that is an
    ancestor of it, by walking `git rev-list --first-parent <to>` (`git merge-base` can
    return the side parent of a merge, which is off the line), and says which commit it chose when that differs
    from what was given; refuses only when that commit is older than the barrel fixture, which
    `7f252764` added;
  - lists the records whose range intersects `(from, to]`, in order, treating a record that
    is still open as ending at `<to>`, and names any part
    of the range that no record covers, which is what comes before `pre-epoch` (or before the
    epoch, until that record exists);
  - prints the barrel and module deltas between the given `from` and `to`, not the records'
    stored deltas, so a consumer whose pin sits inside a record's range is not told about
    names it already has;
  - prints the entries of `additions.md` whose names are in that barrel delta, so a
    consumer reads about new features only when they are new to it;
  - with a `consumer-dir`, runs each record's `searches` over `git ls-files` there, with
    the path.ux submodule path excluded and any `--exclude <pathspec>` honoured, and
    prints per record whether it applies and the number of matching lines per file. A record with
    no searches is always printed. Each pattern is matched
    one line at a time, so `$` means the end of a line;
  - prints the applicable records' bodies in order, so the output is one document the
    consumer's agent can work from.

Searching over `git ls-files` rather than a directory walk is what keeps ignored copies
of path.ux (fairmotion's `dist/` carries two) and untracked build output out of the
report for free. Tracked vendored code (`webgl-app-framework`'s `scripts/extern/`,
fairmotion's tracked PhoneGap bundles) is what `--exclude` is for.

### What `check` cannot catch

- An addition by another plan while a record is open. The open range is exempt, so a
  missing `additions.md` entry is reported only once the record closes, as a name in the
  closed record's **Barrel delta** that the record's prose does not explain. The author
  closing the record reads the delta and asks for the entry.
- An export that moves between two files that both still exist. The barrel keeps the name
  and no file is gone, so nothing moves in either oracle, but a deep import of the old path
  breaks. The author declares it under `modules`.
- A `behaviour`, `dom`, `theme` or `struct` change with no record. Neither oracle moves,
  so the lint passes. The plan author owns the decision, and the pressure-test reviewer
  for the plan reads the record (or its absence) as part of what they attack. This is
  stated in `CLAUDE.md` rather than hidden.
- A record renamed after it landed. Its range is read from the history of the file name, so the
  check reports its changes as uncovered. The `README.md` says to keep the name.
- A type meaning lost while the fixture is rewritten in the version 1 format and back, which no
  current code does.
- A signature change. The fixture holds names only. `emitTypes` (`tsconfigDecl.json`)
  gives signatures, but only for a checked-out tree, so a signature diff means two
  temporary worktrees and two `tsgo` runs. Deferred here; the `ToolProperty` rewrite
  plan should decide for itself whether to add it first, since that plan changes
  signatures more than names and its path.ux range will show little beyond a
  path-controller gitlink bump.

### Authoring rule (`CLAUDE.md`)

Added to the `## Plans` section:

- A commit that adds a name to the `pathux` barrel adds an entry for it to
  `documentation/migrations/additions.md`. This needs no record, and any number of plans
  can do it at once.
- A plan that makes a structural change to a consumer-visible surface (a barrel name
  removed, a file under `scripts/` deleted or renamed, an export moved to another file, or a
  `behaviour`, `dom`, `theme` or
  `struct` change that consumer code can notice) opens a record in
  `documentation/migrations/` before its first such commit and closes it in its last
  stage. Closing the record is one of the plan's tracked stages. A change that fits in one
  commit adds its record already closed. The lint enforces the first two; the author
  decides the rest.
- Run `pnpm run lint:check` before committing, not only after. It checks the working tree, and
  a removal is easy to undo at that point.
- At most one record is open at a time, so two plans that make structural changes land one
  after the other.
- The record is written from the consumer's perspective: what the change means to code
  that uses path.ux, not a summary of the diff.
- The fresh-context pressure test of the plan reads the record too.
- A shim is introduced only when the alternative is an atomic change across repos, and
  it names the record that removes it.

`## Git history` already says a range is read along a first-parent line, and names
`documentation/migrations/`, which stage 1 creates.

### Epoch and the retrospective record

- The epoch is the parent of the commit that adds `README.md` (stage 1). Records cover
  `master` from there forward.
- One retrospective record, `pre-epoch`, covers `6d174730..<epoch>`. `6d174730` is
  `webgl-app-framework`'s pin and an ancestor of `visualnovel`'s, so one record serves both
  consumers that are recent enough to use it. Starting at `7f252764` instead would add 145
  commits that no pinned consumer would read about.
- It is the one record whose range is written down. Its fenced block carries
  `"base": "6d174730…"` and `"result": "epoch"`, and its range is left out of the gap
  rules, which start at the epoch. It can land while another record is open.
- Its **Barrel delta** and **Module delta** are exact. At `fb9c959a` they are 38 names
  added (25 values, 13 types), none removed, and one file deleted
  (`scripts/core/ui_visualviewport.ts`).
- Its prose is written from what landed in that window, and most of it is `behaviour` and
  `dom`:
  - a cancelled pointer ends its modal and commits nothing (`65479117`, `9a8d1720`,
    `1cf4a7f8`);
  - each discrete user action is its own undo step (`461afd76`, `c793521b`);
  - sliders round what they write only when the property set `decimalPlaces`;
  - curves are written through datapaths (`9a95b11e`, `7ad53cb9`);
  - models can be mounted under a path prefix (`96585d69`, `de0aa9f6`);
  - touch sliders, sheets, the back stack and `MarkingMenu`;
  - the splits of `ui_tabs.ts` and `ui_numsliders.ts` into subdirectories, and
    `tab_theme.ts` and `tab_touch.ts`, which came and went inside the window;
  - exports that moved: the B-spline tool ops from `curve/curve1d_bspline.ts` to
    `curve1d_bspline_ops.ts` (`051d2c8` in path-controller), and `ToolTipViewer` from
    `screen/FrameManager_ops.ts` to `tooltip_viewer.ts` (`1102557f`).
- Work on `paint/`, `scripts/uxmodel/` and `buildtools/uxmodel/` is left out except where
  it changed the library.
- Nothing before `6d174730` is covered. `plan` names the uncovered part of a range, and
  `fairmotion` and `noise_fractal_stuff` bump to `6d174730` the old way before the records
  take over. The changes they cross on the way include the removal of `RichEditor`,
  `DocsBrowser`, `simple_docsys` and both tinymce trees.

### Consumer side

- Bumping the gitlink is: `git -C <path.ux> fetch origin`, check out the target in the
  submodule, then `node <path.ux>/buildtools/migration.mjs plan <old> HEAD .` from the
  consumer's root. Records apply → the consumer's agent writes a local migration plan
  under that repo's plan convention, pressure-tested like any plan, and the bump lands
  with it as one branch. Nothing applies → a plain bump commit.
- `visualnovel` gets one line for this beside its existing gitlink-bump guidance. The
  other three superprojects get the same line in their own `CLAUDE.md` when they are next
  touched; that is outside this plan.

### Compatibility shims

- Few by default. Every consumer is agent-maintained and pinned, so a shim earns its
  place only when the alternative is an atomic change across repos.
- Every shim names the record that removes it. `manifest` lists live shims (those whose
  `until` record is not yet closed), so a consumer can see what it is leaning on.

### Cost to undo

- The directory, the script, the lint line and the `CLAUDE.md` sections are all
  reversible in one commit each.
- No SHA is written into a record except in `pre-epoch` and repair records, so a
  history rewrite before publication costs nothing; after publication `## Git history`
  already forbids it.
- The real cost is the workflow: plans that make structural changes land sequentially, and
  such a plan cannot make its first structural change before it has opened a record.
  Relaxing either later means allowing several open records and losing the ability to attribute a gap
  change to one of them; that is the one decision here that is expensive to reverse.

### Deferred

- Signature-level diff through `emitTypes` in temporary worktrees (see above).
- A `theme` oracle from `gen-themes.mjs`.
- Structured `changes[]` entries and codemods, once a rewrite pattern has recurred.
- A record for `path-controller` in its own right.

## Stages

Each stage lands as one commit on `master`, green under `typecheck`, `test` and
`lint:check`.

1. **Directory, template, rules.** `documentation/migrations/README.md` with the
   template; an empty `additions.md` with its heading and entry format;
   `documentation/index.md` entry; the `## Plans` additions to `CLAUDE.md`; the version 2
   barrel fixture and the change to `tests/barrelSurface.test.ts` that writes it. The parent
   of this commit is the epoch. `pnpm run lint:check` has to pass on `master` first: on
   2026-12-23 `lint:prose` reports five older findings.
2. **`barrel-diff`, `module-diff`, `manifest`, `check`.** `buildtools/migration.mjs`
   with those subcommands and `check` wired into `lint:check`. A vitest test,
   `tests/migrationRecords.test.ts`, builds a throwaway git repository with a submodule
   under `tmpdir` and runs each subcommand against it with `--root`, so the test depends on
   no live history and `check` runs in one gate only. Its cases are:
   - one record opened and closed across several commits, and one added closed;
   - an unrecorded removal, and a name added and then removed inside one gap;
   - an unrecorded file deletion in the parent, and one in the submodule;
   - an addition with an entry, one without, and an entry whose name is gone;
   - a shallow clone, and a submodule that is not initialised.

   This stage also says in `CLAUDE.md` and the records' `README.md` that the lint enforces the
   entries and the records, which stage 1 leaves out because nothing does yet.

   `.github/workflows/claude.yml` checks out with `fetch-depth: 1` and allows
   `pnpm run lint:check`, so this stage sets it to `fetch-depth: 0`, which
   `actions/checkout` applies to the submodule too. Any name added to the barrel between
   stage 1 and this stage gets its entry here, and any file deleted in between gets a
   one-commit record or is restored. Landing the two stages back to back avoids both. The
   test adds its submodule with `git -c protocol.file.allow=always`, since git refuses a
   local path otherwise.

3. **`plan`.** The `plan` subcommand with the `git ls-files` search and the composed
   output, tested against a synthetic consumer tree added to the same throwaway
   repository.
4. **The `pre-epoch` record.** Written from the plans and commits listed above, checked
   by `check`. The list is a starting point: the author reads the first-parent log of the
   window for the rest.
5. **Acceptance: `webgl-app-framework`.** In that repo, bump to stage 4's commit, which is
   the first to hold both the tool and the record: run `plan`, act on its output, land the
   bump. Its pin is `pre-epoch`'s `base`, so the bump crosses that record and anything
   recorded since. The deltas alone should ask for nothing: they remove no name, and
   nothing there imports `ui_visualviewport`. The `behaviour` entries should apply, since
   the repo has modal tools and sliders of its own, so this stage tests the searches and
   the prose. The uncovered-range report is tested by running `plan` with
   `7f252764` as `from`, since `plan` refuses the older pins. Anything this stage finds wrong goes back into
   `pre-epoch` and the template.
6. **Consumer-side line in `visualnovel`.** One bullet beside its gitlink-bump guidance.

## Status

- [x] Plan written
- [x] Pressure-tested; findings folded in below
- [x] Reviewed against `fb9c959a` on 2026-12-23; findings folded in below
- [x] Stage 1: directory, template, rules (2026-12-23)
- [x] Stage 2: `barrel-diff`, `module-diff`, `manifest`, `check` (2026-12-23). `pnpm run lint:migrations`
      runs `check` alone. Over `60a2605c..fb9c959a` the tool gives the result found by hand
- [x] Stage 3: `plan` (2026-12-23), tried against `webgl-app-framework` with a stand-in record
- [x] Stage 4: `pre-epoch` record (2026-12-23). A fresh-context agent checked its claims against the code
      at both ends of the range, and the corrections are folded in
- [x] Stage 5: acceptance against `webgl-app-framework` (2026-12-23). The bump and its edits are left
      uncommitted in that repo, since its submodule commit has to be pushed here first. What it found:
  - The deltas asked for nothing, and the app built and passed its unit tests before any edit.
  - The record led to four changes: a `catch` on five file dialogs, `on_cancel` in seven modal tools, an
    undo step for each drag of the app's own direction widget, and two theme values.
  - The record did not say that a tool which cleans up on Escape has to do the same in `on_cancel`, that
    `on_touchcancel` misses a lost capture, that the new icon button border changes the button's size,
    that only a static `canRun` is followed, or that git leaves parts of `example/` behind. It does now.
  - Many places the searches find need no change. The template now asks the author to say which do.
  - `plan` with `7f252764` as `from` reports `7f252764..6d174730` as covered by no record.
- [x] Stage 6: consumer-side line in `visualnovel` (2026-12-23), in the Setup section of its `CLAUDE.md`,
      left uncommitted there

## Pressure test

A fresh-context review returned fifteen findings. What each changed:

1. Enforcement was unsound: a record needed its own `result` SHA, which does not exist
   until the plan's last commit, so every earlier stage was red, and rebase-landing
   invalidated any SHA written on a branch. Fixed by deriving `base`, `result` and the
   epoch from file history, an open/closed status, one open record at a time, and reading
   the line as `--first-parent HEAD`.
2. An unrecorded change could be laundered by the next record landing. Fixed by checking
   that both oracles are invariant across every gap, not only the last one.
3. Deep-module imports outnumber barrel imports in every consumer, and a module move is
   invisible to the barrel. Fixed by adding the `modules` surface with a
   `--diff-filter=DR` oracle.
4. The list of plans in the fixture window was wrong (`gallery-list-mode`,
   `tool-registry`, `datapath-set-fold`, `menu-item-disabling` all predate `7f252764`).
   Fixed from `git log --first-parent 7f252764..HEAD`.
5. The acceptance stage cannot exercise a record's prose, and a pin inside a record's
   range was told about names it already had. Fixed by having `plan` compute the delta
   for the actual range, and by naming stage 5 as the weak test it is.
6. `plan` was invoked from a checkout where neither the tool nor the records existed, and
   `--first-parent master` is undefined in a detached submodule. Fixed: check out `<to>`
   first, read along `--first-parent HEAD`, plain `node`.
7. A gitignore-respecting walker is both a rabbit hole and insufficient (fairmotion
   tracks its bundles). Fixed: search `git ls-files`, add `--exclude`.
8. Refusing a non-first-parent `from` was the wrong response. Fixed: resolve through
   `git merge-base` and say what was chosen.
9. A commit cannot contain its own SHA, and `check` with no records was undefined. Fixed
   by deriving the epoch from `README.md`'s add commit and defining the no-record case.
10. YAML front matter with escaped regexes and no parser; `adds`/`removes` redundant and
    the example violated its own rule. Fixed: fenced JSON block, deltas as fenced text,
    `adds`/`removes` dropped.
11. The test was specified as synthetic while `check` read live history, and `check` ran
    in two gates. Fixed with `--root` and a throwaway repository; `check` runs in
    `lint:check` only.
12. The `## Git history` section the plan relied on was uncommitted. Fixed: stage 1 lands
    it.
13. "`result` is reachable from `base`" was backwards. Fixed.
14. `example/` is an unused oracle. Added as the seed for **Mechanical rewrites**; the
    signature diff stays deferred, with the `ToolProperty` plan told to decide for itself.
15. Cost to undo was not stated. Added.

## Review against the code, 2026-12-23

The plan was three months old and 678 commits behind. A second review checked it against
`fb9c959a`. What changed:

1. `module-diff` could not see files deleted in `path-controller`, where the property plan
   makes all of its deletions. It now diffs the submodule between the two gitlinks.
2. One open record at a time would have queued 18 barrel changes from overlapping plans, all
   of them additions. Joe chose to list additions in a standing file and to keep the rule for
   structural changes.
3. Allowing additions without a record meant that comparing the ends of a gap was no longer
   enough. The gap rule now covers every commit inside the gap.
4. `check` was undefined in a shallow clone, which is what the Claude workflow uses. It now
   fails there with the command that fixes it, and stage 2 changes the workflow.
5. `pre-epoch` would have covered 758 commits. It now starts at `webgl-app-framework`'s pin,
   which leaves 613.
6. `example/` was deleted. `paint/` and `playwright/host/` replace it as the rewrite seed.
7. The `## Git history` section had already landed, so stage 1 no longer includes it.
8. The acceptance stage expected "nothing applies" because of a pin that has since moved. Its
   expected result is restated.

## Second pressure test, 2026-12-23

A fresh-context review attacked the revised design. What each finding changed:

1. A removal that was published before the next record opened would have kept `check` red
   for good. `check` now reads the working tree, and a repair record covers a removal that
   got through.
2. Stage 5 bumped to the epoch, a commit with neither the tool nor the records. It now bumps
   to stage 4's commit.
3. An export that moves between two files that both survive is invisible to both oracles, and
   it happened twice in the `pre-epoch` window. It is now a declared structural change, and
   both moves are listed.
4. "A type that becomes a value still compiles" was false. The fixture now records both
   meanings of a name.
5. Small fixes have no plan file, so `plan` is optional. `pre-epoch` may land while another
   record is open. An open record ends at `<to>` in `plan`.
6. `git merge-base` can return a commit off the first-parent line. Replaced by a walk.
7. The command printed for a missing gitlink would not have fetched it. Corrected, with a
   check that the submodule is initialised.
8. Smaller corrections: the 96-name count, `-M`, the JSON layout, the local submodule in the
   test, and matching line by line.
