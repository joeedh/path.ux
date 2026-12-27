import fs from "node:fs";
import path from "node:path";

// The file `uxmodel export` writes and `uxmodel check` reads. Plain Node, with no DOM and no
// Playwright, so the runner and the specs share one reader and one writer

/** The version of the file's layout. */
export const EXPORT_VERSION = 1;

/** What the reader page returns, as far as this file needs it. */
export interface ExportedOutput {
  readonly schema: { readonly implementations?: readonly { readonly protocol: string }[] };
  readonly side: { readonly states: readonly string[] };
  readonly problems: readonly string[];
}

/** What the file holds. */
export interface ExportFile {
  readonly uxmodelExport: number;
  readonly name: string;
  readonly output: ExportedOutput;
}

/** A file that cannot be used, with the fix to print. */
export class BadExport extends Error {}

/** The text of the export file for an app's read model. */
export function serializeExport(name: string, output: ExportedOutput): string {
  if (output.side.states.length === 0) {
    throw new BadExport(
      "the reader entered no states, so the export would describe no controls; list the app's states in its reader page"
    );
  }
  const file: ExportFile = { uxmodelExport: EXPORT_VERSION, name, output };
  return JSON.stringify(file, null, 2) + "\n";
}

/** Writes `text` to `file` by a temporary file and a rename, so a failed run leaves the old one. */
export function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
}

/** The protocol names the file's claims use. */
export const claimedProtocols = (output: ExportedOutput): string[] => [
  ...new Set((output.schema.implementations ?? []).map((impl) => impl.protocol)),
];

/** Reads the file's text, or throws a BadExport saying what is wrong and how to fix it. */
export function parseExport(text: string, name: string): ExportFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new BadExport(
      `the export is not JSON (${e instanceof Error ? e.message : e}); run uxmodel export again`
    );
  }
  const file = json as Partial<ExportFile> | null;
  if (typeof file !== "object" || file === null || file.uxmodelExport === undefined) {
    throw new BadExport("the file is not an export (it has no uxmodelExport); run uxmodel export");
  }
  if (file.uxmodelExport !== EXPORT_VERSION) {
    throw new BadExport(
      `the export has layout ${file.uxmodelExport}, and this runner reads layout ${EXPORT_VERSION}; run uxmodel export again`
    );
  }
  if (file.name !== name) {
    throw new BadExport(
      `the export is of ${JSON.stringify(file.name)}, and the config is ${JSON.stringify(name)}, so the rule ids would not match; run uxmodel export`
    );
  }
  if (file.output === undefined || file.output.schema === undefined) {
    throw new BadExport("the export holds no model; run uxmodel export again");
  }
  return file as ExportFile;
}
