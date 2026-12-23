// Reads the migration records and works out the range of history each one covers

import path from "node:path";

import { ADDITIONS, MigrationError, README, RECORDS, git, lines, tryGit } from "./history.mjs";

const SURFACES = ["api", "modules", "behaviour", "dom", "theme", "struct"];
export const PRE_EPOCH = "pre-epoch";

/** The `json` block a record starts with. Throws when it is missing or does not parse. */
function frontMatter(text) {
  const block = /^\s*`{3}json\r?\n([\s\S]*?)\r?\n`{3}/.exec(text);
  if (!block) {
    throw new MigrationError("does not start with a json block");
  }
  let front;
  try {
    front = JSON.parse(block[1]);
  } catch (error) {
    throw new MigrationError("has a json block that does not parse: " + error.message);
  }
  if (typeof front !== "object" || front === null || Array.isArray(front)) {
    throw new MigrationError("has a json block that is not an object");
  }
  return front;
}

function isClosed(text) {
  try {
    return text !== undefined && frontMatter(text).status === "closed";
  } catch {
    return false;
  }
}

/** The point before the commit that added the records' README. Records count from here. */
export function findEpoch(history) {
  const args = [
    "log",
    "--first-parent",
    "-m",
    "--no-renames",
    "--diff-filter=A",
    "--format=%H",
    history.points[history.head],
  ];
  const added = lines(git(history.root, [...args, "--", README])).at(-1);
  if (added === undefined) {
    throw new MigrationError("no commit adds " + README + ", so there is no epoch to check from");
  }
  if (history.index.get(added) === 0) {
    throw new MigrationError("the first commit adds " + README + ", so the epoch has no commit");
  }
  return history.index.get(added) - 1;
}

/** The point that closed a record, or undefined while it is open. */
function findResult(history, file, added) {
  let result;
  const changes = history.changesTo(file, added, history.last);
  for (const point of [added, ...changes.map((change) => change.point)]) {
    const closed = isClosed(history.read(history.points[point], file));
    result = closed ? (result ?? point) : undefined;
  }
  return result;
}

/** Problems with a record's front matter that need no history to see. */
function frontProblems(history, name, front) {
  const problems = [];
  const strings = (value) => Array.isArray(value) && value.every((s) => typeof s === "string");

  if (front.name !== name) {
    problems.push('has "name" ' + JSON.stringify(front.name) + ", which is not its file name");
  }
  if (front.status !== "open" && front.status !== "closed") {
    problems.push('needs a "status" of "open" or "closed"');
  }
  if (front.plan !== undefined) {
    const tree = history.points[history.last];
    if (typeof front.plan !== "string" || !history.hasFile(tree, front.plan)) {
      problems.push("names a plan that is not a file: " + front.plan);
    }
  }
  if (!strings(front.surfaces) || front.surfaces.length === 0) {
    problems.push('needs "surfaces", a list of ' + SURFACES.join(", "));
  } else {
    for (const surface of front.surfaces.filter((s) => !SURFACES.includes(s))) {
      problems.push("names an unknown surface: " + surface);
    }
  }
  if (!strings(front.searches)) {
    problems.push('needs "searches", a list of regular expressions');
  } else {
    for (const search of front.searches) {
      try {
        new RegExp(search);
      } catch (error) {
        problems.push("has a search that is not a regular expression: " + error.message);
      }
    }
  }
  const isShim = (s) => typeof s?.name === "string" && typeof s?.until === "string";
  if (!Array.isArray(front.shims) || !front.shims.every(isShim)) {
    problems.push('needs "shims", a list of { "name", "until" }');
  }
  return problems;
}

/** The range that a `pre-epoch` or repair record writes down. */
function writtenRange(history, name, front, epoch) {
  const problems = [];
  const point = (field) => {
    if (name === PRE_EPOCH && field === "result" && front.result === "epoch") {
      return epoch;
    }
    const sha = front[field];
    const found = /^[0-9a-f]{40}$/.test(sha) ? history.index.get(sha) : undefined;
    if (found === undefined) {
      problems.push('needs a "' + field + '" that is a full SHA on the first-parent line of HEAD');
    }
    return found;
  };
  const base = point("base");
  const result = point("result");
  if (problems.length > 0) {
    return { problems };
  }

  if (base >= result) {
    problems.push('has a "base" that does not come before its "result"');
  }
  if (name === PRE_EPOCH && result > epoch) {
    problems.push("ends after the epoch, " + history.label(epoch));
  }
  if (name !== PRE_EPOCH) {
    if (base < epoch) {
      problems.push("starts before the epoch, " + history.label(epoch));
    }
    const args = ["merge-base", "--is-ancestor", front.result, "refs/remotes/origin/master"];
    if (tryGit(history.root, args) === undefined) {
      problems.push(
        "is a repair record, and its range is not on origin/master. Fix the branch instead, or " +
          "fetch origin if the range has been pushed"
      );
    }
  }
  return { base, result, problems };
}

/** Reads every record at the end of the history and works out its range. */
export function readRecords(history) {
  const epoch = findEpoch(history);
  history.load(epoch);
  const tree = history.points[history.last];
  const listed = lines(git(history.root, ["ls-tree", "--name-only", tree, "--", RECORDS + "/"]));
  const files = listed.filter((f) => f.endsWith(".md") && f !== README && f !== ADDITIONS);

  const records = files.map((file) => {
    const name = path.posix.basename(file, ".md");
    const text = history.read(tree, file);
    let front;
    try {
      front = frontMatter(text);
    } catch (error) {
      front = {};
      return {
        ...derivedRange(history, file, epoch),
        name,
        file,
        text,
        front,
        problems: [error.message],
      };
    }

    const problems = frontProblems(history, name, front);
    const written = name === PRE_EPOCH || front.repair === true;
    if (!written) {
      if ("base" in front || "result" in front) {
        problems.push('writes down "base" or "result", which are derived from its history');
      }
      return { ...derivedRange(history, file, epoch), name, file, text, front, problems };
    }

    if (front.status === "open") {
      problems.push("has a written range, so it has to be closed");
    }
    const range = writtenRange(history, name, front, epoch);
    return { ...range, name, file, text, front, problems: [...problems, ...range.problems] };
  });
  return { epoch, records };
}

function derivedRange(history, file, epoch) {
  // the newest commit that added it, so a file that was deleted and added again starts afresh
  const added = history
    .changesTo(file, epoch, history.last)
    .findLast((change) => change.status === "A")?.point;
  if (added === undefined) {
    throw new MigrationError(
      file + " is older than " + README + ", so its range cannot be derived"
    );
  }
  return { base: added - 1, result: findResult(history, file, added) };
}

/** Every record with its range, and the shims that no closed record has removed. */
export function manifest(history) {
  const { epoch, records } = readRecords(history);
  const broken = records.filter((r) => r.problems.length > 0);
  if (broken.length > 0) {
    throw new MigrationError(broken.map((r) => r.file + " " + r.problems[0]).join("\n"));
  }
  const closed = new Set(records.filter((r) => r.result !== undefined).map((r) => r.name));
  return {
    epoch  : history.sha(epoch),
    records: records
      .toSorted((a, b) => a.base - b.base)
      .map(({ name, file, front, base, result }) => ({
        name,
        file,
        plan    : front.plan ?? null,
        status  : front.status,
        surfaces: front.surfaces,
        searches: front.searches,
        base    : history.sha(base),
        // null while the record is open, or closed only in the working tree
        result  : result === undefined ? null : history.sha(result),
      })),
    shims: records.flatMap(({ name, front }) =>
      front.shims.filter((s) => !closed.has(s.until)).map((s) => ({ ...s, record: name }))
    ),
  };
}
