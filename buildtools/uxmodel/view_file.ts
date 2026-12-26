import fs from "node:fs";
import path from "node:path";

// The one place a saved view is held to its file. It imports no test framework, so Playwright
// specs and vitest tests share it; each caller asserts with its own expect.soft

/** The hint for a view the default run of `pnpm run uxmodel` holds. */
export const UPDATE_HINT = "pnpm run uxmodel --update";

/** The hint for a view only the trace run holds. */
export const TRACES_HINT = "pnpm run uxmodel --update --traces";

/** A view's fresh text against its file, with the message to fail with when they differ. */
export interface ViewResult {
  readonly file: string;
  readonly fresh: string;
  /** The file's text with CR stripped, or null when there is no file. */
  readonly committed: string | null;
  readonly same: boolean;
  readonly message: string;
}

const unCR = (text: string) => text.replace(/\r\n/g, "\n");

/**
 * Compares a view's fresh text with its file, copying it to UXMODEL_VIEWS_OUT when that is set.
 * Under UPDATE_VIEWS=1 it rewrites the file only when the content, line endings aside, changed.
 */
export function viewResult(file: string, text: string, hint = UPDATE_HINT): ViewResult {
  const fresh = unCR(text);
  const out = process.env.UXMODEL_VIEWS_OUT;
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, path.basename(file)), fresh);
  }
  let committed = fs.existsSync(file) ? unCR(fs.readFileSync(file, "utf8")) : null;
  if (process.env.UPDATE_VIEWS && committed !== fresh) {
    fs.writeFileSync(file, fresh);
    committed = fresh;
  }
  const message = `${file} is stale; rerun with UPDATE_VIEWS=1, or ${hint}`;
  return { file, fresh, committed, same: committed === fresh, message };
}
