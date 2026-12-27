import path from "node:path";
import { fileURLToPath } from "node:url";

import { readerSettings, runDir, type UxModelConfig } from "./config.ts";
import type { Step } from "./plan.ts";

// Pure: the steps of `export` and of `check`

const posix = (p: string) => p.split(path.sep).join("/");

/** A Playwright config of path.ux's own, relative to an app's root. */
export function libraryConfig(root: string, name: string): string {
  const file = fileURLToPath(new URL(`../../playwright/uxmodel/${name}`, import.meta.url));
  return posix(path.relative(root, file));
}

/** What a plan of either command needs. */
export interface ExportPlanContext {
  readonly config: UxModelConfig;
  readonly root: string;
  /** The export file, absolute. */
  readonly file: string;
  readonly playwright?: string;
  readonly port?: number;
  readonly ownPort?: boolean;
}

const PLAYWRIGHT = "node_modules/@playwright/test/cli.js";

const base = (ctx: ExportPlanContext, name: string): Record<string, string> => ({
  PLAYWRIGHT_HTML_OPEN       : "never",
  PLAYWRIGHT_JSON_OUTPUT_FILE: `${runDir(ctx.config)}/${name}.json`,
  UXMODEL_ROOT               : posix(ctx.root),
  UXMODEL_NAME               : ctx.config.name,
  UXMODEL_EXPORT             : posix(ctx.file),
});

/** The build, then the spec that reads the app's model and writes it. */
export function planExport(ctx: ExportPlanContext): Step[] {
  const { config } = ctx;
  const reader = readerSettings(config);
  const logs = runDir(config);
  return [
    {
      name : "build",
      label: "build",
      kind : "build",
      args : [...config.build.args],
      env  : {},
      log  : `${logs}/build.log`,
      after: [],
    },
    {
      name    : "export",
      label   : "export",
      kind    : "playwright",
      args: [
        ctx.playwright ?? PLAYWRIGHT,
        "test",
        "--config",
        libraryConfig(ctx.root, "export.config.ts"),
        "--project=export",
        "--reporter=list,json",
        `--output=${logs}/export-results`,
      ],
      env: {
        ...base(ctx, "export"),
        PLAYWRIGHT_PORT: String(ctx.port ?? 0),
        ...(ctx.ownPort ? { UXMODEL_OWN_PORT: "1" } : {}),
        UXMODEL_READER_PAGE: reader.page,
        ...(reader.read === undefined ? {} : { UXMODEL_READER_READ: reader.read }),
      },
      log     : `${logs}/export.log`,
      json    : `${logs}/export.json`,
      after   : ["build"],
      projects: ["export"],
    },
  ];
}

/** The one step that holds the export file to the app's rules. */
export function planCheck(ctx: ExportPlanContext): Step[] {
  const { config } = ctx;
  const logs = runDir(config);
  return [
    {
      name    : "check",
      label   : "check (export)",
      kind    : "playwright",
      args: [
        ctx.playwright ?? PLAYWRIGHT,
        "test",
        "--config",
        libraryConfig(ctx.root, "model.config.ts"),
        "--project=check",
        "--reporter=list,json",
        `--output=${logs}/check-results`,
      ],
      env: {
        ...base(ctx, "check"),
        ...(config.rules === undefined ? {} : { UXMODEL_RULES: config.rules }),
        ...(config.protocols === undefined ? {} : { UXMODEL_PROTOCOLS: config.protocols }),
      },
      log     : `${logs}/check.log`,
      json    : `${logs}/check.json`,
      after   : [],
      projects: ["check"],
    },
  ];
}
