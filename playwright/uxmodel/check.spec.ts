import fs from "node:fs";
import { test } from "@playwright/test";

import { BadExport, claimedProtocols, parseExport } from "../../buildtools/uxmodel/exportfile.ts";
import type { UxRules } from "../../scripts/uxmodel/rule_set";
import { checkClaims, type CheckOptions, type ModelOutput } from "./harness";
import { loadDefault } from "./load_module";

// `uxmodel check`: holds an exported model to the app's rules. The model was read in a browser
// earlier, so this needs none, and it takes no snapshots, so it checks the static tier

const need = (name: string) => {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set; run this through uxmodel check`);
  }
  return value;
};

test("the exported model passes the checker's static rules", async () => {
  const root = need("UXMODEL_ROOT");
  const name = need("UXMODEL_NAME");
  const file = parseExport(fs.readFileSync(need("UXMODEL_EXPORT"), "utf8"), name);
  const output = file.output as unknown as ModelOutput;

  const rulesFile = process.env.UXMODEL_RULES;
  const rules = rulesFile === undefined ? undefined : await loadDefault<UxRules>(root, rulesFile);
  const protocolsFile = process.env.UXMODEL_PROTOCOLS;
  const protocols =
    protocolsFile === undefined
      ? undefined
      : await loadDefault<NonNullable<CheckOptions["protocols"]>>(root, protocolsFile);

  // with no module the library's own protocol is supplied, and the reader names any it lacks
  const supplied = new Set((protocols ?? []).map((p) => p.name));
  const missing = claimedProtocols(file.output).filter((p) => !supplied.has(p));
  if (protocols !== undefined && missing.length > 0) {
    throw new BadExport(
      `the export's claims name the protocol ${missing.join(", ")}; list it in the config's protocols module`
    );
  }

  const claims = checkClaims(output, { name, protocols, rules });
  const violated = claims.findings.filter((f) => f.status === "violated");
  console.log(`check: ${claims.findings.length} findings, ${violated.length} violated`);

  // the report shows an error's first line, so it names what failed
  const found = [
    ...output.problems.map((p) => `reader: ${p}`),
    ...claims.model.problems.map((p) => `model: ${p}`),
    ...claims.notProved.map((p) => `not proved: ${p}`),
    ...violated.map((f) => `${f.rule} ${f.subject}: ${f.message}`),
  ];
  if (found.length > 0) {
    throw new Error(`${found.length} faults in the export: ${found.slice(0, 3).join(" | ")}`);
  }
});
