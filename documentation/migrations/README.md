# Migration records

These files are for an app that pins path.ux as a submodule. They say what changed between its old pin
and its new one.

To bring an app forward, fetch path.ux, check out the new commit in the submodule, and run this from the
root of the app:

```bash
node <path.ux>/buildtools/migration.mjs plan <old commit> HEAD .
```

It needs the full history of path.ux and of `scripts/path-controller`, and nothing installed. It prints one
document with:

- the names and files that changed between the two commits;
- the entries of [additions.md](additions.md) for names that are new to the app;
- each record that applies, oldest first, and the files in the app that its searches match. It searches the
  files git tracks in the app, without path.ux. `--exclude <pathspec>` leaves out more, such as vendored
  code;
- any part of the range that no record covers.

A record applies when its range overlaps the commits the app crosses and one of its searches matches. The
range starts at the parent of the commit that added its file. It ends at the commit that set
its `status` to `closed`. Both are on the line that `git log --first-parent` prints.

[pre-epoch.md](pre-epoch.md) covers the history from `6d174730` to the commit before the records began. An
app pinned to an older commit updates to `6d174730` first, the way it did before there were records.
[The plan](../plans/migration-records.md) holds the design.

## When to write one

- A commit that adds a name to the `pathux` barrel adds an entry to `additions.md`. It needs no
  record.
- A structural change needs a record. These are structural changes:
  - a barrel name is removed, or loses its value or its type meaning;
  - a file under `scripts/` is deleted or renamed;
  - an export moves out of a file that still exists;
  - a `behaviour`, `dom`, `theme` or `struct` change that existing consumer code can notice.
- A plan opens its record before its first structural change and closes it in its last stage. The file
  is named after the plan's file. The front matter is filled in when the record opens, and the prose
  may wait until it closes.
- A change that fits in one commit adds its record already closed. If it has no plan, the record
  leaves out `plan` and is named for the change.
- At most one record is open at a time.
- A record keeps its file name, even when its plan is renamed. The range is read from the history of that
  file name, so a renamed record no longer covers its own changes.

`pnpm run lint:check` enforces the entries, the records for a removed name or file, and the generated
sections. It checks the working tree as well as the history, so run it before you commit. It cannot see
an export that moves between two files or any change under the last four surfaces below, so the author has
to record those unprompted.

## Commands

- `pnpm run lint:migrations` runs the check alone.
- `node buildtools/migration.mjs barrel-diff <commit>` prints the **Barrel delta** block from that commit to
  the working tree, and `module-diff <commit>` prints the **Module delta** block. When a record is ready to
  close, the check names the commit to pass.
- `node buildtools/migration.mjs manifest` lists every record with its range, and the shims still in place.

## Surfaces

- `api`: names reachable from the `pathux` barrel.
- `modules`: files under `scripts/` that were deleted or renamed, and exports that moved between
  files.
- `behaviour`: the same signature with a different effect.
- `dom`: element structure, custom-element tag names and CSS class names.
- `theme`: theme keys and what they mean.
- `struct`: nstructjs scripts for anything a consumer's save file can contain.

## Template

Write for the person or agent updating an app: say what each change means to code that uses path.ux,
and leave out how the library implemented it. Keep every heading. Under one that does not apply, say so
in one line.

- The `json` block comes first in the file. `status` is `open` or `closed`.
- `searches` are regular expressions that JavaScript and `git grep -E` read the same way. An app whose
  files match none of them is not affected. A search shows where to look, so say in the text which of
  the places it finds need a change.
- `until` names the record that removes the shim, or is `unscheduled`.
- A record holds no commit SHAs. The exceptions are `pre-epoch` and a repair record, which the plan
  describes.

````markdown
```json
{
  "name"    : "the-record-file-name",
  "plan"    : "documentation/plans/the-plan.md",
  "status"  : "open",
  "surfaces": ["api", "behaviour"],
  "searches": ["\\bOldName\\b"],
  "shims"   : [{ "name": "OldName", "until": "unscheduled" }]
}
```

# Title

## Barrel delta

The output of `barrel-diff`, pasted in unedited: the names added and removed, split into values and
types. Notes go below the block.

## Module delta

The output of `module-diff`: the files under `scripts/` that were deleted or renamed.

## What changed

One paragraph for each change, with OLD and NEW code where one replaces the other.

## Mechanical rewrites

- `from` → `to`, for each substitution that needs no reading of the code around it.

## Semantic changes

What a rewrite cannot express, such as a call that now does something different.

## Save files

What an old file contains, whether it still loads, and what it becomes.

## Compatibility

Each shim this record adds, what it stands in for, and the record that removes it. Shims from earlier
records that this one removes.

## Validation

The commands to run when done, and the searches that must find nothing.
````
