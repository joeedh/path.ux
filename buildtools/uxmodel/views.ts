import fs from "node:fs";
import path from "node:path";

// The views a run found stale: each fresh copy the specs wrote, compared with its working-tree
// file with line endings normalised, and the lines that differ counted

/** Where paint's saved views live. */
export const VIEWS_DIR = "tests/uxadapter/views";

/** The views only the trace run holds; a stale one is regenerated with --update --traces. */
export const TRACE_VIEWS = new Set([
  "paint.trace_findings.txt",
  "paint.review_findings.txt",
  "paint.touch-transform.txt",
  "paint.touch-before.txt",
  "paint.touch-trace-run.txt",
  "paint.writes_unseen.txt",
]);

/** A view whose fresh copy differs from its file. */
export interface StaleView {
  /** The committed file, relative to the root. */
  readonly view: string;
  /** The fresh copy, relative to the root. */
  readonly fresh: string;
  readonly added: number;
  readonly removed: number;
  /** The `distinct findings by status` counts that changed, as "violated 3 -> 5". */
  readonly counts: string;
  readonly trace: boolean;
}

const lines = (text: string) => {
  const all = text.replace(/\r\n/g, "\n").split("\n");
  if (all[all.length - 1] === "") all.pop();
  return all;
};

/** The lines only in `before` and only in `after`, by a longest common subsequence. */
export function lineDiff(before: string, after: string): { added: number; removed: number } {
  const a = lines(before);
  const b = lines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  // one row of the LCS table at a time
  let prev = new Uint32Array(y.length + 1);
  for (let i = 1; i <= x.length; i++) {
    const row = new Uint32Array(y.length + 1);
    for (let j = 1; j <= y.length; j++) {
      row[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    }
    prev = row;
  }
  const common = prev[y.length];
  return { added: y.length - common, removed: x.length - common };
}

const HEADER = /distinct findings by status: (.*)$/m;

/** The status counts of a findings header, such as `violated 3, proved 49`. */
function statusCounts(text: string): Map<string, number> | null {
  const m = HEADER.exec(text);
  if (!m) return null;
  const out = new Map<string, number>();
  for (const part of m[1].split(",")) {
    const [status, n] = part.trim().split(/\s+/);
    if (status && n !== undefined) out.set(status, Number(n));
  }
  return out;
}

/** The counts that changed between two findings headers, or "" when none did. */
export function countsChange(before: string, after: string): string {
  const a = statusCounts(before);
  const b = statusCounts(after);
  if (!a || !b) return "";
  const statuses = [...new Set([...a.keys(), ...b.keys()])];
  return statuses
    .filter((s) => a.get(s) !== b.get(s))
    .map((s) => `${s} ${a.get(s) ?? 0} -> ${b.get(s) ?? 0}`)
    .join(", ");
}

/** Each fresh copy in `freshDir` that differs from its view, sorted by name. */
export function staleViews(root: string, freshDir: string): StaleView[] {
  const dir = path.join(root, freshDir);
  if (!fs.existsSync(dir)) return [];
  const out: StaleView[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const fresh = fs.readFileSync(path.join(dir, name), "utf8");
    const viewFile = path.join(root, VIEWS_DIR, name);
    const committed = fs.existsSync(viewFile) ? fs.readFileSync(viewFile, "utf8") : "";
    if (committed.replace(/\r\n/g, "\n") === fresh.replace(/\r\n/g, "\n")) continue;
    out.push({
      view : `${VIEWS_DIR}/${name}`,
      fresh: `${freshDir}/${name}`,
      ...lineDiff(committed, fresh),
      counts: countsChange(committed, fresh),
      trace : TRACE_VIEWS.has(name),
    });
  }
  return out;
}
