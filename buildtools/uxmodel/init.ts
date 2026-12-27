import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { optionsHelp, parseOptions, UsageError, type OptionSpec } from "./options.ts";

// uxmodel init: writes the files an app needs to use the UX model checker, from the templates in
// templates/. It never overwrites a file, and it runs before any config is loaded

/** What `init` was asked for. */
export interface InitOptions {
  /** The app's root, as an absolute path. */
  readonly dir: string;
  /** The app's name, which the config, the specs and the reader page use. */
  readonly name: string;
  /** The folder of the path.ux checkout, relative to the app's root. */
  readonly pathux: string;
  /** Whether to write an authored model, for an app started from its design. */
  readonly model: boolean;
  readonly help: boolean;
}

/** The options of the init command, declared once for the parser and the help. */
export const INIT_OPTIONS: readonly OptionSpec[] = [
  { name: "dir", value: "folder", summary: "the app's root, default the current folder" },
  { name: "name", value: "app", summary: "the app's name, default the folder's name" },
  {
    name   : "pathux",
    value  : "folder",
    summary: "the path.ux checkout relative to the root, default extern/path.ux",
  },
  {
    name   : "model",
    summary: "also write an authored model, for an app started from its design",
  },
  { name: "help", short: "h", summary: "show this text" },
];

export const initUsage = `Usage: uxmodel init [options]

Writes the files an app needs to use the UX model checker. A file that exists is left alone.

Options:
${optionsHelp(INIT_OPTIONS)}`;

const NAME = /^[A-Za-z0-9][A-Za-z0-9 _.-]*$/;
const FOLDER = /^[A-Za-z0-9_./-]+$/;

/** Reads the arguments after `init`. */
export function parseInitArgs(argv: readonly string[], cwd: string): InitOptions {
  const parsed = parseOptions(INIT_OPTIONS, argv);
  const dir = path.resolve(cwd, parsed.last("dir") ?? ".");
  const name = parsed.last("name") ?? path.basename(dir);
  const pathux = parsed.last("pathux") ?? "extern/path.ux";
  if (!NAME.test(name)) {
    throw new UsageError(
      `the name ${JSON.stringify(name)} may hold letters, digits, space, _ . and -`
    );
  }
  if (!FOLDER.test(pathux)) {
    throw new UsageError(`--pathux ${JSON.stringify(pathux)} must be a plain relative folder`);
  }
  return {
    dir,
    name,
    pathux: pathux.replace(/\/+$/, ""),
    model : parsed.has("model"),
    help  : parsed.has("help"),
  };
}

/** One file `init` writes: where it goes, and the template it comes from. */
export interface InitFile {
  readonly out: string;
  readonly template: string;
  /** Written only with `--model`. */
  readonly model?: boolean;
}

export const INIT_FILES: readonly InitFile[] = [
  { out: "uxmodel.config.ts", template: "uxmodel.config.ts.tmpl" },
  { out: "build.mjs", template: "build.mjs.tmpl" },
  { out: "tsconfig.json", template: "tsconfig.json.tmpl" },
  { out: "playwright.config.ts", template: "playwright.config.ts.tmpl" },
  // makes the folder's files ES modules in an app whose own package is not one
  { out: "uxmodel/package.json", template: "uxmodel/package.json.tmpl" },
  { out: "uxmodel/index.html", template: "uxmodel/index.html.tmpl" },
  { out: "uxmodel/page.ts", template: "uxmodel/page.ts.tmpl" },
  { out: "uxmodel/declarations.ts", template: "uxmodel/declarations.ts.tmpl" },
  { out: "uxmodel/rules.ts", template: "uxmodel/rules.ts.tmpl" },
  { out: "uxmodel/model.ts", template: "uxmodel/model.ts.tmpl", model: true },
  { out: "specs/smoke.spec.ts", template: "specs/smoke.spec.ts.tmpl" },
  { out: "specs/harness.spec.ts", template: "specs/harness.spec.ts.tmpl" },
];

/** What a template is filled with. */
export interface FillValues {
  readonly name: string;
  readonly pathux: string;
  readonly model: boolean;
  /** Keep the `init:begin app` and `init:end app` lines, which mark what an app replaces. */
  readonly markers?: boolean;
}

const IF_MODEL = /^\s*\/\/ init:if model\s*$/;
const END_IF = /^\s*\/\/ init:end if\s*$/;
const REGION = /^\s*\/\/ init:(begin|end) app\s*$/;
const MODEL_SUFFIX = / \/\/ init:model$/;

/** Fills a template: its model-only lines, its app markers and its `{{name}}` and `{{pathux}}`. */
export function fillTemplate(text: string, values: FillValues): string {
  const lines: string[] = [];
  let skipping = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (IF_MODEL.test(line)) {
      skipping = !values.model;
    } else if (END_IF.test(line)) {
      skipping = false;
    } else if (skipping) {
      continue;
    } else if (MODEL_SUFFIX.test(line)) {
      if (values.model) lines.push(line.replace(MODEL_SUFFIX, ""));
    } else if (REGION.test(line) && values.markers !== true) {
      continue;
    } else {
      lines.push(line);
    }
  }
  return lines
    .join("\n")
    .replaceAll("{{name}}", values.name)
    .replaceAll("{{pathux}}", values.pathux);
}

const TEMPLATES = fileURLToPath(new URL("./templates/", import.meta.url));

/** The files `init` would write, with their contents. */
export function planInit(options: InitOptions, templates = TEMPLATES) {
  return INIT_FILES.filter((f) => f.model !== true || options.model).map((f) => ({
    out    : f.out,
    content: fillTemplate(fs.readFileSync(path.join(templates, f.template), "utf8"), options),
  }));
}

/** Where output goes, so a test can read it. */
export interface InitIo {
  readonly cwd: string;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const consoleIo: InitIo = {
  cwd: process.cwd(),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};

/** Runs `init`, and answers the exit code: 0 done, 2 usage error. */
export function runInit(argv: readonly string[], io: InitIo = consoleIo): number {
  let options: InitOptions;
  try {
    options = parseInitArgs(argv, io.cwd);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    io.err(`uxmodel init: ${e.message}`);
    io.err(initUsage);
    return 2;
  }
  if (options.help) {
    io.out(initUsage);
    return 0;
  }
  const written: string[] = [];
  const skipped: string[] = [];
  for (const file of planInit(options)) {
    const target = path.join(options.dir, file.out);
    if (fs.existsSync(target)) {
      skipped.push(file.out);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
    written.push(file.out);
  }
  io.out(`uxmodel init: wrote ${written.length} files in ${options.dir}`);
  for (const f of written) io.out(`  wrote   ${f}`);
  for (const f of skipped) io.out(`  skipped ${f} (it exists)`);
  const main = `node ${options.pathux}/buildtools/uxmodel/main.ts`;
  io.out("");
  io.out("Next:");
  io.out("  1. fill in each line marked INIT-TODO: grep -rn INIT-TODO .");
  io.out(
    `  2. ${options.model ? `${main} run --only model, until the model passes, then ` : ""}${main} run`
  );
  io.out(`  3. to keep the model the app describes: ${main} export, then ${main} check`);
  return 0;
}
