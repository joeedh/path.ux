import fs from "fs";
import { expect, test } from "@playwright/test";

import { schemaFromJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { termsOf } from "../../scripts/uxmodel/predicate";
import { nextFrames } from "./app";
import { CLOSED, openReader, STATES, takeStep, type ReaderWindow } from "./uxmodel_states";

// What each closed precondition's canRun reads in the driven states, held against what the terms
// its requires names read (step 4.6). Kept as a committed view that UPDATE_VIEWS=1 rewrites. Run
// `pnpm run build` first

const VIEW = "tests/uxadapter/views/paint.canrun_reads.txt";
const SCHEMA = "tests/uxadapter/views/paint.schema.txt";

type CanRunReads = {
  answer: string;
  sameAnswer: boolean;
  reads: string[];
  getters: Record<string, string[]>;
};
type Reads = { terms: Record<string, string[]>; commands: Record<string, CanRunReads> };
type PageWindow = ReaderWindow & { readsNow(ids: string[], terms: string[]): Promise<Reads> };

/**
 * A read made on the context, which every term and every canRun makes in its own way. The
 * context is a stack of context objects (`_stack`) over the app state (`_state`).
 */
const onRoot = (read: string) => !/[.[]/.test(read.replace(/^_stack\[n\]\.?/, ""));

/** A read as the view shows it, with the context's own path dropped. */
const shown = (read: string) =>
  read.replace(/^_stack\[n\]\._state\./, "").replace(/^_stack\[n\]\./, "ctx.");

/** The context's own bookkeeping, which a datapath lookup reads and a canRun need not. */
const bookkeeping = (read: string) => /^_stack(\.|$)|^_inside_map/.test(read);

/** Reads past the context's own, which are reads of the model. */
function modelReads(reads: string[]): string[] {
  return reads.filter((read) => !onRoot(read) && !bookkeeping(read));
}

/**
 * The reads of a run that fetched a value rather than an object to read on through: those that
 * no other read of the run extends, by a key, an index or an `instanceof` test (`path:kind`).
 * `doc` and `doc.layers` are not leaves of `doc.layers.length`.
 */
function leaves(reads: string[]): string[] {
  return reads.filter(
    (read) =>
      !reads.some(
        (other) =>
          other !== read && /^[.[:]/.test(other.slice(read.length)) && other.startsWith(read)
      )
  );
}

/**
 * Whether the named terms make a canRun's read: themselves, or, for a getter, by making every
 * read made inside it. `doc.active` is covered by the reads of `doc.activeLayer` and `doc.layers`.
 */
function covered(
  read: string,
  byNamed: Set<string>,
  getters: Record<string, string[]>,
  within: string[] = []
): boolean {
  if (byNamed.has(read)) {
    return true;
  }
  const inner = getters[read];
  // a getter that reads itself, through other getters, is not covered by that read
  if (inner === undefined || within.includes(read)) {
    return false;
  }
  return modelReads(inner).every((made) => covered(made, byNamed, getters, [...within, read]));
}

test("what each closed canRun reads, against the terms its requires names", async ({ page }) => {
  test.setTimeout(180_000);
  await openReader(page);
  const output = await page.evaluate(() => (window as unknown as PageWindow).readPaintModel());
  const { model } = schemaFromJSON(output.schema as never, { protocols: [Selection], terms: [] });

  const named = new Map<string, string[]>();
  for (const command of model.commands.values()) {
    if (command.requires !== undefined) {
      named.set(command.id, [...new Set(termsOf(command.requires).map((t) => t.path))].sort());
    }
  }
  expect([...named.keys()].sort()).toEqual([...CLOSED].sort());
  const terms = fs
    .readFileSync(SCHEMA, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("state "))
    .map((line) => line.slice(6, line.indexOf(":")))
    // an instance's term (canvases[n].zoom) has no one datapath, and no requires names one
    .filter((term) => !term.includes("[n]"));

  await openReader(page);
  await page.evaluate(() => (window as unknown as PageWindow).useMemoryClipboard());

  // per command: its canRun's reads that no named term makes, and the named terms whose value
  // the canRun read in some state
  const extra = new Map(CLOSED.map((id) => [id, new Set<string>()]));
  const touched = new Map(CLOSED.map((id) => [id, new Set<string>()]));
  const termLeaves = new Map(terms.map((t) => [t, new Set<string>()]));
  const changed: string[] = [];
  for (const state of STATES) {
    for (const [step, arg] of state.steps) {
      if (step === "fresh page") {
        await openReader(page);
        await page.evaluate(() => (window as unknown as PageWindow).useMemoryClipboard());
      } else {
        await takeStep(page, step, arg);
      }
    }
    await nextFrames(page);
    const now = await page.evaluate(
      ([ids, names]) => (window as unknown as PageWindow).readsNow(ids, names),
      [CLOSED, terms] as const
    );
    const termReads = new Map(terms.map((t) => [t, modelReads(now.terms[t])]));
    for (const [term, reads] of termReads) {
      leaves(reads).forEach((read) => termLeaves.get(term)!.add(read));
    }
    for (const id of CLOSED) {
      const out = now.commands[id];
      if (!out.sameAnswer) {
        changed.push(`${state.name}: ${id}`);
      }
      const reads = modelReads(out.reads);
      const made = new Set(reads);
      const byNamed = new Set(named.get(id)!.flatMap((t) => termReads.get(t)!));
      reads
        .filter((read) => !covered(read, byNamed, out.getters))
        .forEach((read) => extra.get(id)!.add(read));
      for (const term of named.get(id)!) {
        if (leaves(termReads.get(term)!).some((read) => made.has(read))) {
          touched.get(id)!.add(term);
        }
      }
    }
  }

  // a proxy that changed an answer would make that state's reads worthless
  expect(changed).toEqual([]);

  const lines = [
    "# For each command with a closed precondition, in the driven states, its canRun's reads of",
    "# the model against the reads its requires' named terms make when evaluated, a list by its",
    "# members' keys (reads of the context itself are left out). A read is a property path; [n]",
    "# stands for any index, and path:kind is an instanceof test.",
    "#   not made by a named term: canRun reads, in some state, that no named term makes there;",
    "#                             a getter counts as made when every read made inside it is",
    "#   named, value not read   : a named term none of whose value reads (its leaves, listed at the",
    "#                             end) the canRun made in any state",
    "",
  ];
  let differ = 0;
  for (const id of [...CLOSED].sort()) {
    const names = named.get(id)!;
    const reads = [...extra.get(id)!].map(shown).sort();
    const notRead = names.filter((t) => !touched.get(id)!.has(t));
    differ += reads.length + notRead.length > 0 ? 1 : 0;
    lines.push(id);
    lines.push(`  named                    : ${names.join(", ") || "-"}`);
    lines.push(`  not made by a named term : ${reads.join(", ") || "-"}`);
    lines.push(`  named, value not read    : ${notRead.join(", ") || "-"}`);
  }
  lines.push(
    "",
    `# ${differ} of ${CLOSED.length} commands differ`,
    "",
    "# each term's value reads"
  );
  for (const [term, set] of termLeaves) {
    lines.push(`${term}: ${[...set].map(shown).sort().join(", ") || "(none)"}`);
  }
  const text = lines.join("\n") + "\n";

  if (process.env.UPDATE_VIEWS) {
    fs.writeFileSync(VIEW, text);
  }
  expect(text, `${VIEW} is stale; rerun with UPDATE_VIEWS=1`).toBe(
    fs.readFileSync(VIEW, "utf8").replace(/\r\n/g, "\n")
  );
});
