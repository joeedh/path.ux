// Writes the document an app's maintainer works from when moving its path.ux pin forward

import fs from "node:fs";
import path from "node:path";

import { parseAdditions } from "./check.mjs";
import { barrelDelta, fence, formatDelta, moduleDelta, requireSurface } from "./delta.mjs";
import {
  ADDITIONS,
  FIXTURE,
  History,
  MigrationError,
  README,
  git,
  lines,
  resolveCommit,
  short,
} from "./history.mjs";
import { PRE_EPOCH, readRecords } from "./records.mjs";

/** The newest point on the history's line that `from` contains. */
function findStart(history, from) {
  const args = ["log", "--first-parent", "-m", "--no-renames", "--diff-filter=A", "--format=%H"];
  const tip = history.points[history.last];
  const oldest = lines(git(history.root, [...args, tip, "--", FIXTURE])).at(-1);
  if (oldest === undefined) {
    throw new MigrationError(FIXTURE + " does not exist at " + short(tip));
  }

  const start = lines(git(history.root, ["rev-list", from]))
    .map((sha) => history.index.get(sha) ?? -1)
    .reduce((a, b) => Math.max(a, b), -1);
  if (start < history.index.get(oldest)) {
    throw new MigrationError(
      short(from) +
        " is older than " +
        short(oldest) +
        ", the first commit that lists what the " +
        "barrel exports, so there is nothing to compare it with. Move the pin to that commit first."
    );
  }
  return start;
}

/** The records whose range has commits after `start`, oldest first, and where coverage begins. */
function findRecords(history, start) {
  if (history.read(history.points[history.last], README) === undefined) {
    return { records: [], covered: history.last };
  }
  const { epoch, records } = readRecords(history);
  const broken = records.find((r) => r.base === undefined || !Array.isArray(r.front.searches));
  if (broken) {
    throw new MigrationError(broken.file + " " + broken.problems[0]);
  }
  return {
    records: records
      .filter((r) => (r.result ?? history.last) > start)
      .sort((a, b) => a.base - b.base),
    covered: records.find((r) => r.name === PRE_EPOCH)?.base ?? epoch,
  };
}

/** The text of every file the app tracks, without path.ux itself. */
function* consumerFiles(root, dir, excludes) {
  if (!fs.existsSync(dir)) {
    throw new MigrationError(dir + " does not exist");
  }
  const pathspecs = excludes.map((spec) => ":(exclude)" + spec);
  const own = path.relative(fs.realpathSync.native(dir), fs.realpathSync.native(root));
  if (own && !own.startsWith("..") && !path.isAbsolute(own)) {
    pathspecs.push(":(exclude,literal)" + own.split(path.sep).join("/"));
  }

  const listed = git(dir, ["ls-files", "-s", "-z", "--", ".", ...pathspecs]).split("\0");
  const seen = new Set();
  for (const entry of listed) {
    // a regular file; the other modes are symlinks and submodules
    const file = /^100\d+ [^\t]*\t([\s\S]*)$/.exec(entry)?.[1];
    const full = file && path.join(dir, file);
    if (!full || seen.has(file) || !fs.existsSync(full)) {
      continue;
    }
    seen.add(file);
    const bytes = fs.readFileSync(full);
    // git calls a file binary by the same test
    if (!bytes.subarray(0, 8000).includes(0)) {
      yield { file, lines: bytes.toString("utf8").split(/\r?\n/) };
    }
  }
}

/** Counts, for each record, the lines of each file that match one of its searches. */
function searchConsumer(records, files) {
  const compiled = records.map((record) => {
    try {
      return { hits: [], searches: record.front.searches.map((search) => new RegExp(search)) };
    } catch (error) {
      throw new MigrationError(record.file + " has a search that is broken: " + error.message);
    }
  });
  for (const { file, lines: text } of files) {
    for (const { hits, searches } of compiled) {
      const count = text.filter((line) => searches.some((search) => search.test(line))).length;
      if (count > 0) {
        hits.push({ file, count });
      }
    }
  }
  return compiled.map(({ hits }) => hits);
}

/** The lines that introduce one record in the list at the top. */
function describeRecord(history, start, record, hits) {
  const end = record.result === undefined ? "still open" : history.label(record.result);
  const notes = [];
  if (record.base < start) {
    notes.push("  - The old pin is inside this range, so the app already has part of it.");
  }
  let verdict = "";
  if (record.front.searches.length === 0) {
    verdict = ": it has no searches, so read it to see whether it applies";
  } else if (hits?.length === 0) {
    verdict = ": does not apply, because nothing matches its searches";
  } else if (hits) {
    verdict = ": applies";
    notes.push(...hits.map(({ file, count }) => "  - " + file + ": " + count));
  }
  const range = history.label(record.base) + ".." + end;
  return ["- **" + record.name + "** (" + range + ")" + verdict, ...notes];
}

/**
 * The upgrade document for moving a pin from one path.ux commit to another. With a `consumer`
 * directory, it searches the app there and leaves out the records that do not apply to it.
 */
export function plan(root, { from: fromRev, to: toRev, consumer, excludes = [] }) {
  const history = new History(root, toRev);
  const from = resolveCommit(root, fromRev);
  const to = history.points[history.last];
  const start = findStart(history, from);
  const out = ["# path.ux " + short(from) + " to " + short(to), ""];

  if (start === history.last) {
    return [
      ...out,
      short(from) + " already contains " + short(to) + ". There is nothing to do.",
    ].join("\n");
  }
  if (history.points[start] !== from) {
    out.push(
      short(from) +
        " is not on the first-parent line of " +
        short(to) +
        ". The records are read " +
        "from " +
        history.label(start) +
        ", the newest commit there that it contains.",
      ""
    );
  }

  const { records, covered } = findRecords(history, start);
  if (start < covered) {
    const gap = history.label(start) + ".." + history.label(covered);
    out.push(
      "No record covers " +
        gap +
        ". The deltas below include it, but changes in behaviour are only " +
        "in its commits: `git log --first-parent " +
        gap +
        "`",
      ""
    );
  }

  const hits = consumer && searchConsumer(records, consumerFiles(root, consumer, excludes));
  out.push("## Records", "");
  records.forEach((record, i) => out.push(...describeRecord(history, start, record, hits?.[i])));
  if (records.length === 0) {
    out.push("None.");
  }

  // compared with `from` itself, so a pin inside a record's range is not told what it already has
  const barrel = barrelDelta(requireSurface(history, from), requireSurface(history, to));
  out.push("", "## Barrel delta", "", fence(formatDelta(barrel)));
  out.push("", "## Module delta", "", fence(formatDelta(moduleDelta(history, from, to))));

  const added = new Set(barrel.slice(0, 2).flatMap(([, names]) => names));
  const { entries } = parseAdditions(history.read(to, ADDITIONS) ?? "");
  const news = entries.filter((entry) => entry.names.some((name) => added.has(name)));
  out.push("", "## New names", "");
  out.push(...(news.length > 0 ? news.map((entry) => "- " + entry.text) : ["None described."]));

  records.forEach((record, i) => {
    const applies = !hits || hits[i].length > 0 || record.front.searches.length === 0;
    if (applies) {
      const body = record.text.replace(/^\s*`{3}json\r?\n[\s\S]*?\r?\n`{3}[^\n]*\n/, "");
      out.push("", "---", "", body.replaceAll("\r\n", "\n").trim());
    }
  });
  return out.join("\n");
}
