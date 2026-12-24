import { type Page } from "@playwright/test";

import { schemaFromJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { evalPred, termsOf, type Pred, type Term } from "../../scripts/uxmodel/predicate";
import { expect, nextFrames, test } from "./app";
import { termValues } from "./uxmodel_dom";
import { CLOSED, OPAQUE, openReader, STATES, takeStep, type ReaderWindow } from "./uxmodel_states";

// Each command's closed precondition in the paint app's model, held against what its canRun
// answers, in states driven through the running app. Run `pnpm run build` first

type Answer = { reason: string; later: boolean };

/**
 * The closed commands no driven state shows on one side, with why that side is out of reach.
 * The keys are the command and the side the states never reach.
 */
const ONE_SIDED: Record<string, string> = {
  "layer.duplicate() false":
    "it refuses only with no active layer, and a file with none is given one as it loads (F2)",
};

/**
 * Each term's value as the model reads it. A list reads as its members' keys, in order, and an
 * enum as its item's name, as the adapter's snapshot reads it (scripts/uxadapter/snapshot.ts).
 */
async function envOf(page: Page, terms: readonly Term[]) {
  const raw = await termValues(
    page,
    terms.map((t) => t.path)
  );
  const enums = await page.evaluate(
    (paths) => {
      type Api = {
        resolvePath(ctx: unknown, path: string): { prop?: { enum?: { values: object } } };
      };
      const C = (window as unknown as { C: { api: Api } }).C;
      return paths.map((path) => (C.api.resolvePath(C, path).prop?.enum?.values ?? {}) as object);
    },
    terms.filter((t) => t.type.t === "enum").map((t) => t.path)
  );
  const names = new Map(
    terms.filter((t) => t.type.t === "enum").map((t, i) => [t.path, Object.entries(enums[i])])
  );
  return (term: Term): unknown => {
    const text = raw[term.path];
    if (text === undefined || text.startsWith("throws")) {
      throw new Error(`the term ${term.path} does not read: ${text}`);
    }
    const value = JSON.parse(text) as unknown;
    const items = names.get(term.path);
    return items === undefined ? value : (items.find(([, n]) => n === value)?.[0] ?? value);
  };
}

test("each closed precondition agrees with canRun in every driven state", async ({ page }) => {
  test.setTimeout(120_000);
  await openReader(page);
  const output = await page.evaluate(() => (window as unknown as ReaderWindow).readPaintModel());
  const { model } = schemaFromJSON(output.schema as never, {
    protocols: [Selection],
    terms    : [],
  });

  // the model's commands split into the closed ones and the opaque ones, as the lists say
  const requires = new Map<string, Pred>();
  for (const command of model.commands.values()) {
    if (command.requires !== undefined) {
      requires.set(command.id, command.requires);
    }
  }
  expect([...requires.keys()].sort()).toEqual([...CLOSED].sort());
  const opaque = [...model.commands.values()].filter((c) => c.opaque).map((c) => c.id);
  expect(opaque.sort()).toEqual([...OPAQUE].sort());
  const invariants = model.guarantees.flatMap((g) => (g.kind === "invariant" ? [g] : []));
  expect(invariants.map((g) => g.id)).toEqual(["selection-on-active-layer", "has-a-brush"]);
  const terms = [
    ...new Set(
      [...requires.values(), ...invariants.map((g) => g.holds)].flatMap((p) => termsOf(p))
    ),
  ];

  // the app left as the reader left it is changed, so the states start from a fresh page
  await openReader(page);
  await page.evaluate(() => (window as unknown as ReaderWindow).useMemoryClipboard());

  const seen = new Map(CLOSED.map((id) => [id, new Set<boolean>()]));
  const mismatches: string[] = [];
  const pasteAnswers: Answer[] = [];
  for (const state of STATES) {
    for (const [step, arg] of state.steps) {
      if (step === "fresh page") {
        await openReader(page);
        await page.evaluate(() => (window as unknown as ReaderWindow).useMemoryClipboard());
      } else {
        await takeStep(page, step, arg);
      }
    }
    await nextFrames(page);
    const answers = await page.evaluate(
      (ids) => (window as unknown as ReaderWindow).refusals(ids),
      [...CLOSED, ...OPAQUE]
    );
    const env = await envOf(page, terms);

    for (const id of CLOSED) {
      const expected = state.enabled.includes(id);
      const app = answers[id].reason === "";
      const predicted = evalPred(requires.get(id)!, env);
      seen.get(id)!.add(predicted);
      expect(answers[id].later, `${id} answers at once`).toBe(false);
      if (app !== expected) {
        mismatches.push(`${state.name}: ${id} canRun says ${app}, the table ${expected}`);
      }
      if (predicted !== app) {
        mismatches.push(
          `${state.name}: ${id} requires is ${predicted}, canRun ${app} (${answers[id].reason})`
        );
      }
    }
    for (const inv of invariants) {
      expect(evalPred(inv.holds, env), `${inv.id} in ${state.name}`).toBe(true);
    }
    pasteAnswers.push(answers["shape.paste()"]);
  }
  expect(mismatches).toEqual([]);

  // each closed precondition is seen both true and false, or the list says why one side is not
  const oneSided = [...seen].flatMap(([id, sides]) =>
    sides.size === 2 ? [] : [`${id} ${String(!sides.has(false) ? false : true)}`]
  );
  expect(oneSided.sort()).toEqual(Object.keys(ONE_SIDED).sort());

  // paste refuses at once on the layer, and otherwise answers later from the clipboard, which no
  // term holds: on the same editable layer it refuses before the copy and may run after it
  expect(pasteAnswers.filter((a) => !a.later).every((a) => a.reason !== "")).toBe(true);
  const copied = STATES.findIndex((s) => s.steps.some(([, arg]) => arg === "shape.copy()"));
  const before = pasteAnswers[copied - 1];
  expect(before.later && before.reason !== "").toBe(true);
  expect(pasteAnswers[copied]).toEqual({ reason: "", later: true });
});
