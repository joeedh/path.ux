#!/usr/bin/env node
// Checks the migration records in documentation/migrations/, and generates their delta sections.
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
import { History, MigrationError, README, canonical } from "./migration/history.mjs";
import { manifest } from "./migration/records.mjs";

const USAGE = `usage: node buildtools/migration.mjs <command> [--root <dir>]

  check                  check the records, additions.md and the history they cover
  barrel-diff <a> [<b>]  print a record's Barrel delta block
  module-diff <a> [<b>]  print a record's Module delta block
  manifest               print every record with its derived range, as JSON

<b> defaults to the working tree.`;

function main(argv) {
  const args = [...argv];
  let root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const at = args.indexOf("--root");
  if (at >= 0) {
    const [, dir] = args.splice(at, 2);
    if (!dir) {
      throw new MigrationError(USAGE);
    }
    root = path.resolve(dir);
  }

  const [command, ...rest] = args;
  const takes = {
    "check"      : [0, 0],
    "manifest"   : [0, 0],
    "barrel-diff": [1, 2],
    "module-diff": [1, 2],
  };
  const [min, max] = Object.hasOwn(takes, command) ? takes[command] : [1, 0];
  if (rest.length < min || rest.length > max) {
    throw new MigrationError(USAGE);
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
    const a = history.resolve(rest[0]);
    const b = rest[1] ? history.resolve(rest[1]) : history.points[history.last];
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
