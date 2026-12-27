import { test } from "@playwright/test";

import { serializeExport, writeAtomic } from "../../buildtools/uxmodel/exportfile.ts";
import { uxmodelHost } from "../../buildtools/uxmodel/playwright.ts";
import { openReader, readModel } from "./harness";

// `uxmodel export`: opens the app's reader page, reads its model, and writes it to a file

const need = (name: string) => {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set; run this through uxmodel export`);
  }
  return value;
};

test("the app's reader page reads its model, and the export is written", async ({ page }) => {
  const address = need("UXMODEL_READER_PAGE").replace(/\\/g, "/").replace(/^\/+/, "");
  const reader = { url: `${uxmodelHost()}/${address}`, read: process.env.UXMODEL_READER_READ };

  await openReader(page, reader);
  const output = await readModel(page, reader);
  const file = need("UXMODEL_EXPORT");
  writeAtomic(file, serializeExport(need("UXMODEL_NAME"), output));
  console.log(`export: wrote ${file}`);
});
