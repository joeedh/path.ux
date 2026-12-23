// What changed between two commits: barrel names, and files under scripts/

import { FIXTURE, MigrationError, SUBMODULE, git, short } from "./history.mjs";

/** The names the barrel exports at a commit or tree, or undefined before the fixture existed. */
export function readSurface(history, treeish) {
  const text = history.read(treeish, FIXTURE);
  if (text === undefined) {
    return undefined;
  }
  try {
    const { version = 1, values, types } = JSON.parse(text);
    return { version, values: new Set(values), types: new Set(types) };
  } catch (error) {
    throw new MigrationError(
      FIXTURE + " at " + short(treeish) + " is unreadable: " + error.message
    );
  }
}

export function requireSurface(history, treeish) {
  const surface = readSurface(history, treeish);
  if (!surface) {
    throw new MigrationError(FIXTURE + " does not exist at " + short(treeish));
  }
  return surface;
}

/**
 * Types in `a` that `b` does not have. A version 1 fixture lists a name that is both a value and a
 * type as a value only, so a name among its values may still be a type.
 */
export function typesMissing(a, b) {
  return [...a.types].filter(
    (name) => !b.types.has(name) && (b.version >= 2 || !b.values.has(name))
  );
}

export const valuesMissing = (a, b) => [...a.values].filter((name) => !b.values.has(name));

export function barrelDelta(a, b) {
  return [
    ["Values added", valuesMissing(b, a)],
    ["Types added", typesMissing(b, a)],
    ["Values removed", valuesMissing(a, b)],
    ["Types removed", typesMissing(a, b)],
  ];
}

/** Reads `git diff --name-status -z` limited to deletions and renames. */
function parseNameStatus(text, prefix) {
  const fields = text.split("\0");
  const deleted = [];
  const renamed = [];
  for (let i = 0; i < fields.length && fields[i];) {
    if (fields[i][0] === "R") {
      renamed.push(prefix + fields[i + 1] + " -> " + prefix + fields[i + 2]);
      i += 3;
    } else {
      deleted.push(prefix + fields[i + 1]);
      i += 2;
    }
  }
  return { deleted, renamed };
}

export function moduleDelta(history, a, b) {
  // -M and -l are passed so that the user's git configuration cannot change the result
  const flags = ["--name-status", "-z", "-M", "-l10000", "--diff-filter=DR"];
  const own = parseNameStatus(git(history.root, ["diff", ...flags, a, b, "--", "scripts/"]), "");

  const from = history.gitlink(a);
  const to = history.gitlink(b);
  let sub = { deleted: [], renamed: [] };
  if (from && to && from !== to) {
    sub = parseNameStatus(history.subDiff(from, to, flags), SUBMODULE + "/");
  }
  return [
    ["Deleted", [...own.deleted, ...sub.deleted]],
    ["Renamed", [...own.renamed, ...sub.renamed]],
  ];
}

export const isEmpty = (groups) => groups.every(([, items]) => items.length === 0);

/** The body of the text block that a record pastes in. */
export function formatDelta(groups) {
  if (isEmpty(groups)) {
    return "No change.";
  }
  return groups
    .filter(([, items]) => items.length > 0)
    .map(([title, items]) => [title + ":", ...items.toSorted().map((s) => "  " + s)].join("\n"))
    .join("\n\n");
}

export const fence = (body) => "```text\n" + body + "\n```";

/** Splits markdown into lines, each marked with whether it is part of a fenced block. */
export function scanFences(text) {
  let open;
  return text.split(/\r?\n/).map((line) => {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      const closes =
        mark && mark[1][0] === open[0] && mark[1].length >= open.length && !mark[2].trim();
      if (closes) {
        open = undefined;
      }
      return { line, fenced: true };
    }
    open = mark?.[1];
    return { line, fenced: mark !== null };
  });
}

/** The first `text` block under a `##` heading, or undefined when there is none. */
export function deltaBlock(text, heading) {
  const scanned = scanFences(text);
  const start = scanned.findIndex((l) => !l.fenced && l.line.trim() === "## " + heading);
  if (start < 0) {
    return undefined;
  }
  let end = scanned.findIndex((l, i) => i > start && !l.fenced && /^##? /.test(l.line));
  end = end < 0 ? scanned.length : end;

  const section = scanned.slice(start, end).map((l) => l.line);
  const from = section.findIndex((line) => /^`{3}text\s*$/.test(line));
  const to = section.findIndex((line, i) => i > from && /^`{3}\s*$/.test(line));
  return from < 0 || to < 0
    ? undefined
    : section
        .slice(from + 1, to)
        .join("\n")
        .trimEnd();
}
