import { pathToFileURL } from "node:url";
import path from "node:path";
import { expect, test } from "@playwright/test";

import type { Model } from "../../scripts/uxmodel/model";
import type { UxRules } from "../../scripts/uxmodel/rule_set";
import { checkModel } from "./harness";

// The design loop: holds an authored model to the checker's rules by itself, with no app built

const need = (name: string) => {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set; run this through pnpm run uxmodel`);
  }
  return value;
};

/**
 * Loads a module of the app and takes its default export. Where the app's package is not
 * `"type": "module"`, Playwright loads the file as CommonJS and the default is wrapped once more.
 */
async function load<T>(root: string, file: string): Promise<T> {
  const module = (await import(pathToFileURL(path.resolve(root, file)).href)) as {
    default: T | { default: T };
  };
  const value = module.default;
  const wrapped = typeof value === "object" && value !== null && "default" in value;
  return (wrapped ? (value as { default: T }).default : value) as T;
}

test("the authored model passes the checker's static rules", async () => {
  const root = need("UXMODEL_ROOT");
  const made = await load<Model | (() => Model)>(root, need("UXMODEL_MODEL"));
  const model = typeof made === "function" ? made() : made;
  const rulesFile = process.env.UXMODEL_RULES;
  const rules = rulesFile === undefined ? undefined : await load<UxRules>(root, rulesFile);

  const result = checkModel(model, { name: need("UXMODEL_NAME"), rules });
  console.log(`model: ${result.summary}`);
  expect(result.problems).toEqual([]);
  expect(result.violated).toEqual([]);
});
