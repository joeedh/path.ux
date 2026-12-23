#!/usr/bin/env node
// Checks the migration records in documentation/migrations/, generates their delta sections, and
// tells an app what changed between two pins.
// Consumers run this from a pinned checkout with no install step, so it needs only node and git

import path from "node:path";
import { fileURLToPath } from "node:url";

import { check } from "./migration/check.mjs";
import {
  barrelDelta,
  fence,
  formatDelta,
  moduleDelta,
  requireSurface,
} from "./migration/delta.mjs";
import { History, MigrationError, README, canonical, resolveCommit } from "./migration/history.mjs";
import { plan } from "./migration/plan.mjs";
import { manifest } from "./migration/records.mjs";

const USAGE = `usage: node buildtools/migration.mjs <command> [--root <dir>]

  check                  check the records, additions.md and the history they cover
  barrel-diff <a> [<b>]  print a record's Barrel delta block
  module-diff <a> [<b>]  print a record's Module delta block
  manifest               print every record with its derived range, as JSON
  plan <from> <to> [<app>] [--exclude <pathspec>]...
                         print what an app needs to know to move its pin

<b> defaults to the working tree. <app> is a directory in the app's repository. When it is given,
plan searches the files tracked there, and leaves out the records that do not apply to them.`;

/** Removes every `name <value>` pair from `args` and returns the values. */
function takeOption(args, name) {
  const values = [];
  for (let at = args.indexOf(name); at >= 0; at = args.indexOf(name)) {
    const [, value] = args.splice(at, 2);
    if (!value) {
      throw new MigrationError(USAGE);
    }
    values.push(value);
  }
  return values;
}

function main(argv) {
  const args = [...argv];
  const home = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const root = path.resolve(takeOption(args, "--root").at(-1) ?? home);
  const excludes = takeOption(args, "--exclude");

  const [command, ...rest] = args;
  const takes = {
    "check"      : [0, 0],
    "manifest"   : [0, 0],
    "barrel-diff": [1, 2],
    "module-diff": [1, 2],
    "plan"       : [2, 3],
  };
  const [min, max] = Object.hasOwn(takes, command) ? takes[command] : [1, 0];
  if (rest.length < min || rest.length > max || (excludes.length > 0 && rest.length < 3)) {
    throw new MigrationError(USAGE);
  }

  if (command === "plan") {
    const [from, to, app] = rest;
    const consumer = app && path.resolve(app);
    console.log(plan(root, { from, to, consumer, excludes }));
    return;
  }

  const history = new History(root);
  if (command === "check") {
    const { problems, records } = check(history);
    if (problems.length > 0) {
      const more = "See " + README + " for when a change needs a record or an entry.";
      throw new MigrationError(problems.join("\n") + "\n\n" + more);
    }
    console.log("Migration records are consistent (" + records.length + " records).");
  } else if (command === "manifest") {
    console.log(JSON.stringify(manifest(history), null, 2));
  } else {
    const a = resolveCommit(root, rest[0]);
    const b = rest[1] ? resolveCommit(root, rest[1]) : history.points[history.last];
    const groups =
      command === "barrel-diff"
        ? barrelDelta(requireSurface(history, a), requireSurface(history, b))
        : moduleDelta(history, a, b);
    console.log(fence(formatDelta(groups)));
  }
}

const invoked = process.argv[1];
if (invoked && canonical(invoked) === canonical(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof MigrationError)) {
      throw error;
    }
    console.error(error.message);
    process.exitCode = 1;
  }
}
