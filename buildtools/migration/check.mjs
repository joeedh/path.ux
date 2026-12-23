// The rules that `pnpm run lint:check` enforces on the migration records

import {
  barrelDelta,
  deltaBlock,
  formatDelta,
  isEmpty,
  moduleDelta,
  requireSurface,
  scanFences,
  typesMissing,
  valuesMissing,
} from "./delta.mjs";
import { ADDITIONS, FIXTURE, SUBMODULE } from "./history.mjs";
import { PRE_EPOCH, readRecords } from "./records.mjs";

// the mode git gives a submodule
const GITLINK = "160000";

/** The entries of additions.md, every name they list, and the entries that could not be read. */
export function parseAdditions(text) {
  const items = [];
  let inItem = false;
  for (const { line, fenced } of scanFences(text)) {
    if (!fenced && /^[-*] /.test(line)) {
      items.push(line.slice(2).trim());
      inItem = true;
    } else if (inItem && !fenced && /^\s+\S/.test(line)) {
      items[items.length - 1] += " " + line.trim();
    } else {
      inItem = false;
    }
  }

  const entries = [];
  const unreadable = [];
  for (const item of items) {
    const entry = /^(`[\w$]+`(?:,\s*`[\w$]+`)*)\s+[—–-]+\s+\S/.exec(item);
    if (!entry) {
      unreadable.push(item);
      continue;
    }
    const names = [...entry[1].matchAll(/`([\w$]+)`/g)].map((match) => match[1]);
    entries.push({ names, text: item });
  }
  return { entries, names: new Set(entries.flatMap((e) => e.names)), unreadable };
}

/** Names that some commit in a gap exports and its last one does not, and names the gap adds. */
export function gapNames(history, gap) {
  const changes = history.changesTo(FIXTURE, gap.start, gap.end);
  const points = [gap.start, ...changes.map((change) => change.point)];
  history.readAll(
    points.map((point) => history.points[point]),
    FIXTURE
  );
  const states = points.map((point) => ({
    point,
    surface: requireSurface(history, history.points[point]),
  }));
  const first = states[0].surface;
  const end = states.at(-1).surface;

  const lost = new Map();
  const added = new Set();
  for (let i = 0; i < states.length; i++) {
    const { surface } = states[i];
    for (const name of [...surface.values, ...surface.types]) {
      if (!first.values.has(name) && !first.types.has(name)) {
        added.add(name);
      }
    }
    if (i === 0) {
      continue;
    }
    // a later step that drops the same name again overwrites this one
    const before = states[i - 1].surface;
    for (const [meaning, missing] of [
      ["value", valuesMissing],
      ["type", typesMissing],
    ]) {
      const gone = new Set(missing(before, end));
      for (const name of missing(before, surface)) {
        if (gone.has(name)) {
          lost.set(name + " " + meaning, { name, meaning, point: states[i].point });
        }
      }
    }
  }
  return { lost: [...lost.values()], added };
}

/** Files under scripts/ that some commit in a gap has and its last one does not. */
export function gapFiles(history, gap) {
  const lost = new Map();
  const follow = (status, file, point) => {
    // a file that comes back is not lost
    if (status === "D") {
      lost.set(file, point);
    } else {
      lost.delete(file);
    }
  };

  const changes = history.changed(gap.start, gap.end);
  const isBump = (change) => change.oldMode === GITLINK && change.newMode === GITLINK;
  const pairs = changes.filter(isBump).map((change) => [change.oldId, change.newId]);
  const bumps = history.subBumps(pairs);

  for (const change of changes) {
    if (isBump(change)) {
      for (const { status, file } of bumps.shift()) {
        follow(status, change.file + "/" + file, change.point);
      }
    } else if (/^"?scripts\//.test(change.file)) {
      follow(change.status, change.file, change.point);
    }
  }
  return [...lost].map(([file, point]) => ({ file, point }));
}

/** Problems with one record's generated sections. */
function deltaProblems(history, record) {
  const { base, result, front, text } = record;
  const [a, b] = [history.points[base], history.points[result]];
  const range = history.label(base) + (result === history.last ? "" : " " + history.label(result));
  const surfaces = Array.isArray(front.surfaces) ? front.surfaces : [];
  const problems = [];

  const sections = [
    [
      "Barrel delta",
      "api",
      "barrel-diff",
      barrelDelta(requireSurface(history, a), requireSurface(history, b)),
    ],
    ["Module delta", "modules", "module-diff", moduleDelta(history, a, b)],
  ];
  for (const [heading, surface, command, groups] of sections) {
    const pasted = deltaBlock(text, heading);
    // an empty delta may be one line of prose, which is what the template asks for
    const matches = pasted === undefined ? isEmpty(groups) : pasted === formatDelta(groups);
    if (!matches) {
      problems.push(
        'has a "' +
          heading +
          '" section that does not match its range. Paste in the output of:\n' +
          "    node buildtools/migration.mjs " +
          command +
          " " +
          range
      );
    }
    if (!isEmpty(groups) && !surfaces.includes(surface)) {
      problems.push('has a "' + heading + '", so its "surfaces" need "' + surface + '"');
    }
  }
  return problems;
}

/** The parts of the history that no record covers, and problems with how the ranges fit. */
function findGaps(history, epoch, records) {
  const problems = [];
  const ranged = records
    .filter((r) => r.name !== PRE_EPOCH && r.base !== undefined && r.base >= epoch)
    .map((r) => ({ ...r, end: r.result ?? history.last }))
    .sort((a, b) => a.base - b.base || a.end - b.end);

  const open = ranged.filter((r) => r.result === undefined);
  if (open.length > 1) {
    problems.push(
      "More than one record is open: " +
        open.map((r) => r.name).join(", ") +
        ". Close one before opening the next."
    );
  }

  const gaps = [];
  let start = epoch;
  let previous;
  for (const record of ranged) {
    if (record.base > start) {
      gaps.push({ start, end: record.base });
    } else if (record.base < start && previous) {
      const bothOpen = record.result === undefined && previous.result === undefined;
      if (!bothOpen) {
        problems.push("The ranges of " + previous.file + " and " + record.file + " overlap.");
      }
    }
    if (record.end > start) {
      start = record.end;
      previous = record;
    }
  }
  if (start < history.last) {
    gaps.push({ start, end: history.last });
  }
  return { gaps, problems };
}

/** Runs every rule and returns the problems found, each a message for the user. */
export function check(history) {
  const { epoch, records } = readRecords(history);
  const problems = [];

  for (const record of records) {
    const own = [...record.problems];
    if (own.length === 0 && record.result !== undefined) {
      own.push(...deltaProblems(history, record));
    }
    problems.push(...own.map((p) => record.file + " " + p));
  }

  const ranges = findGaps(history, epoch, records);
  problems.push(...ranges.problems);

  const tree = history.points[history.last];
  const now = requireSurface(history, tree);
  const inBarrel = (name) => now.values.has(name) || now.types.has(name);
  const text = history.read(tree, ADDITIONS);
  if (text === undefined) {
    problems.push(ADDITIONS + " is missing.");
  }
  const additions = parseAdditions(text ?? "");
  for (const item of additions.unreadable) {
    problems.push(
      ADDITIONS +
        " has an entry that cannot be read. It needs backticked names, a dash and a " +
        "description:\n    " +
        item
    );
  }
  for (const name of additions.names) {
    if (!inBarrel(name)) {
      problems.push(ADDITIONS + " lists " + name + ", which the barrel does not export.");
    }
  }

  // a name that a record removed and another brought back is described by that second record
  const staysFrom = (point, name) =>
    [point, ...history.changesTo(FIXTURE, point, history.last).map((change) => change.point)]
      .map((p) => requireSurface(history, history.points[p]))
      .every((surface) => surface.values.has(name) || surface.types.has(name));

  const undescribed = new Set();
  for (const gap of ranges.gaps) {
    const names = gapNames(history, gap);
    const where = (point) => (point === history.last ? "The working tree" : history.label(point));
    for (const { name, meaning, point } of names.lost) {
      problems.push(
        where(point) + " removes the " + meaning + " " + name + " and no record covers it."
      );
    }
    for (const { file, point } of gapFiles(history, gap)) {
      const stale = point === history.last && file.startsWith(SUBMODULE + "/");
      problems.push(
        where(point) +
          " deletes or renames " +
          file +
          " and no record covers it." +
          (stale ? " If the submodule is only out of date, run: git submodule update" : "")
      );
    }
    for (const name of names.added) {
      if (staysFrom(gap.end, name) && !additions.names.has(name)) {
        undescribed.add(name);
      }
    }
  }
  for (const name of [...undescribed].sort()) {
    problems.push(ADDITIONS + " needs an entry for " + name + ", which is new to the barrel.");
  }
  return { problems, records };
}
