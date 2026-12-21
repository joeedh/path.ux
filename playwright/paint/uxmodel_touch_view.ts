import fs from "fs";
import { expect, test, type Page } from "@playwright/test";

import { type SideTables } from "../../scripts/uxadapter/side";
import { type Finding } from "../../scripts/uxmodel/check_frame";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { PLAYWRIGHT_HOST } from "../location";
import { screenPasses } from "./app";
import { type TouchSide } from "./uxmodel_rules_touch_custom";
import { type Taken } from "./uxmodel_run";

// The views the touch specs keep, and what they share. Each view is written under UPDATE_VIEWS=1,
// and otherwise the text of the run is held to it

/** What the reader's page offers a spec of the touch shell. */
export type TouchWindow = {
  readPaintModel(): Promise<{ schema: SchemaJSON; side: SideTables; problems: string[] }>;
  readSnapshot(schema: SchemaJSON): Promise<Taken["read"]>;
  enterPhoneState(i: number): Promise<void>;
  phoneStateNames(): string[];
  phoneClosings: TouchSide["closings"];
  scrollBack(): void;
  showControl(id: string): void;
};

/** Loads the page that reads the model, with the touch shell, and waits until the app is up. */
export async function openPhoneReader(page: Page) {
  await page.goto(`${PLAYWRIGHT_HOST}/paint/uxmodel/index.html?mobile=1`);
  await page.waitForFunction(() =>
    (
      window as unknown as {
        C?: { screen?: { sareas: { area?: { view?: { canvas: { width: number } } } }[] } };
      }
    ).C?.screen?.sareas.some((s) => s.area?.view?.canvas.width)
  );
  await screenPasses(page, 3);
}

/** Writes a committed view under UPDATE_VIEWS=1, and otherwise holds the text against it. */
export function view(file: string, text: string) {
  if (process.env.UPDATE_VIEWS) {
    fs.writeFileSync(file, text);
  }
  expect(text, `${file} is stale; rerun with UPDATE_VIEWS=1`).toBe(
    fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : ""
  );
}

/** Skips a spec written for the touch shell on every project but the phone's. */
export function phoneOnly(project: string) {
  test.skip(test.info().project.name !== project, "reads the touch shell, on a phone");
}

/** The findings one state gave. */
export interface StateFindings {
  readonly name: string;
  readonly findings: readonly Finding[];
}

const label = (n: number) => `s${String(n).padStart(2, "0")}`;

/** Each result once, with the states it came from, sorted within its status. */
function linesByStatus(runs: readonly StateFindings[]): Map<string, string[]> {
  const where = new Map<string, Map<string, number[]>>();
  runs.forEach((run, i) => {
    for (const f of run.findings) {
      const given = f.given === undefined ? "" : ` | given: ${f.given.join(", ")}`;
      const line = `${f.rule} | ${f.subject} | ${f.message}${given}`;
      const lines = where.get(f.status) ?? new Map<string, number[]>();
      const states = lines.get(line) ?? [];
      lines.set(line, states.includes(i + 1) ? states : [...states, i + 1]);
      where.set(f.status, lines);
    }
  });
  return new Map(
    [...where].map(([status, lines]) => [
      status,
      [...lines]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(
          ([line, states]) =>
            `${line} | in: ${states.length === runs.length ? "all" : states.map(label).join(" ")}`
        ),
    ])
  );
}

/** The results as text, the violated ones first and the ones that hold last. */
export function findingsByStatus(
  title: string,
  spec: string,
  runs: readonly StateFindings[],
  rest: readonly string[] = []
): string {
  const lines = linesByStatus(runs);
  const order = ["violated", "unverified", "waived", "proved", "observed"];
  const statuses = [...order, ...[...lines.keys()].filter((s) => !order.includes(s)).sort()];
  return `${[
    `# ${title}: rule | subject | message | given | in`,
    `# Regenerate with UPDATE_VIEWS=1 (playwright/paint/${spec})`,
    `# distinct findings by status: ${statuses.map((s) => `${s} ${lines.get(s)?.length ?? 0}`).join(", ")}`,
    ...runs.map((run, i) => `# ${label(i + 1)} ${run.name}`),
    ...statuses.flatMap((s) => ["", `## ${s}`, ...(lines.get(s) ?? [])]),
    ...rest,
  ].join("\n")}\n`;
}
