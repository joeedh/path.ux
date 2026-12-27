import { expect, test } from "@playwright/test";

import type { Model } from "../../scripts/uxmodel/model";
import type { UxRules } from "../../scripts/uxmodel/rule_set";
import { checkModel } from "./harness";
import { loadDefault as load } from "./load_module";

// The design loop: holds an authored model to the checker's rules by itself, with no app built

const need = (name: string) => {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set; run this through pnpm run uxmodel`);
  }
  return value;
};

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
