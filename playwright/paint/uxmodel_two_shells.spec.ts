import { isDeepStrictEqual } from "node:util";

import { expect, type Page } from "@playwright/test";

import { TOUCH_ROUTES, type TouchRoute } from "../../paint/editors/phone/routes";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { type Model } from "../../scripts/uxmodel/model";
import { PLAYWRIGHT_HOST } from "../location";
import { screenPasses, test } from "./app";
import { MOBILE_PROJECT } from "./spec_traces";
import { readSchema } from "./uxmodel_run";
import { phoneOnly } from "./uxmodel_touch_view";

// One model for two shells: the schema read from the desktop shell and the one read from the touch
// shell, in one run, hold the same commands, terms, kinds, machines, keymaps and claims. Each shell
// owns its scopes, nodes, families and surfaces. Run `pnpm run build` first

type ShellWindow = {
  C?: {
    screen?: { sareas: { area?: { view?: { canvas: { width: number } } } }[] };
  };
  readPaintModel(): Promise<{ schema: SchemaJSON }>;
};

async function readShell(page: Page, mobile: 0 | 1): Promise<SchemaJSON> {
  await page.goto(`${PLAYWRIGHT_HOST}/paint/uxmodel/index.html?mobile=${mobile}`);
  await page.waitForFunction(() =>
    (window as unknown as ShellWindow).C?.screen?.sareas.some((s) => s.area?.view?.canvas.width)
  );
  await screenPasses(page, 3);
  const out = await page.evaluate(() => (window as unknown as ShellWindow).readPaintModel());
  return out.schema;
}

/**
 * The commands of the question that New and Open ask. Both shells register them and ask it, and
 * only the touch shell's states open it, so the desktop's model has no route to them.
 */
const ASKED_ON_TOUCH = ["paint.discard_and_new()", "paint.keep_unsaved()"];

type Named = Readonly<Record<string, unknown>>;

/** What one schema holds and the other does not, or holds otherwise, each entry by its name. */
function differences(
  what: string,
  desktop: readonly unknown[],
  touch: readonly unknown[],
  name: (entry: Named) => string
): string[] {
  const byName = (list: readonly unknown[]) =>
    new Map((list as readonly Named[]).map((entry) => [name(entry), entry]));
  const [a, b] = [byName(desktop), byName(touch)];
  return [...new Set([...a.keys(), ...b.keys()])].sort().flatMap((id) => {
    if (!a.has(id) || !b.has(id)) {
      return [`${what} ${id}: only the ${a.has(id) ? "desktop" : "touch"} shell has it`];
    }
    return isDeepStrictEqual(a.get(id), b.get(id))
      ? []
      : [`${what} ${id}: the shells declare it apart`];
  });
}

/** Whether the model has the route that routes.ts gives a command. */
function modelHas(model: Model, command: string, route: TouchRoute): boolean {
  if (route.kind === "control") {
    return model.routesTo(command).some((r) => r.via === "menu" || r.via === "button");
  }
  // routes.ts writes the active brush's id as *, and the model writes any index as n
  const key = `prop:${route.path.replace("[*]", "[n]")}`;
  return [...model.nodes.keys()].some((id) => id.endsWith(`/${key}`));
}

test("one model describes the desktop shell and the touch shell", async ({ page }) => {
  phoneOnly(MOBILE_PROJECT);
  test.setTimeout(240_000);
  const desktop = await readShell(page, 0);
  const touch = await readShell(page, 1);

  // each reading is of its own shell
  const scopes = (schema: SchemaJSON) => schema.scopes.map((s) => s.id);
  expect(scopes(desktop)).not.toContain("paint_phone_main_bar");
  expect(scopes(touch)).toContain("paint_phone_main_bar");

  const by = (key: string) => (entry: Named) => String(entry[key]);
  expect([
    ...differences("command", desktop.commands, touch.commands, by("id")),
    ...differences("term", desktop.terms, touch.terms, by("path")),
    ...differences("kind", desktop.kinds, touch.kinds, by("name")),
    ...differences("machine", desktop.machines, touch.machines, by("id")),
    ...differences("keymap", desktop.keymaps, touch.keymaps, by("id")),
    ...differences(
      "claim",
      desktop.implementations,
      touch.implementations,
      (claim) => `${JSON.stringify(claim.protocol)}@${String(claim.scope)}`
    ),
  ]).toEqual(ASKED_ON_TOUCH.map((id) => `command ${id}: only the touch shell has it`));
});

test("the touch model has every route that routes.ts gives a finger", async ({ page }) => {
  phoneOnly(MOBILE_PROJECT);
  test.setTimeout(240_000);
  const { model } = readSchema(await readShell(page, 1));

  const missing = Object.entries(TOUCH_ROUTES)
    .filter(([command, route]) => !modelHas(model, command, route))
    .map(([command]) => command);
  expect(missing, "routes.ts has a route that the model lacks").toEqual([]);

  // a key or a menu row on the desktop is what routes.ts lists, so only those commands are asked
  const keyed = new Set(model.routes.filter((r) => r.via === "hotkey").map((r) => r.command));
  const unlisted = [...keyed].filter(
    (command) =>
      TOUCH_ROUTES[command] === undefined &&
      model.routesTo(command).some((r) => r.via === "menu" || r.via === "button")
  );
  expect(unlisted, "the model has a route that routes.ts lacks").toEqual([]);
});
