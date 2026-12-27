import path from "node:path";

// What pnpm run uxmodel needs to know about the app it checks: where its specs, views and bundles
// are, and what its build and unit steps are. This checkout's is uxmodel.config.ts at the root

/** The app's own specs, as paths relative to the app's root. */
export interface SpecsConfig {
  /** The gate specs that run in the desktop project, in order. */
  readonly desktop: readonly string[];
  /** The gate specs that run in the touch project; none when the app has no touch gate. */
  readonly touch?: readonly string[];
  /** The spec that writes the schema view the notification test reads. */
  readonly schema: string;
  /** Where Playwright's reports start their file paths, relative to the root; "playwright" if omitted. */
  readonly testDir?: string;
  /** The rule run over recorded traces, desktop and touch. Without it there is no --traces. */
  readonly traceRun?: string;
  readonly touchTraceRun?: string;
  /** The folder of specs that the record run records. */
  readonly recordDir?: string;
  /** Where the record run puts the traces, emptied before it starts. */
  readonly specTraces?: string;
}

/** The Playwright projects the gate runs in. */
export interface ProjectsConfig {
  readonly desktop: string;
  readonly touch?: string;
}

/** The unit step, and the one test that reads a view the specs write. */
export interface UnitConfig {
  /** Vitest filters, paths relative to the root; none when the app has no unit step. */
  readonly filters: readonly string[];
  readonly notification?: {
    readonly test: string;
    /** The view the test reads; the step is skipped when the schema spec found it stale. */
    readonly schemaView: string;
  };
}

/** The build step: its command after `node`, and the bundles it must leave newer than its start. */
export interface BuildConfig {
  readonly args: readonly string[];
  readonly bundles: readonly string[];
  /** The folders whose .ts and .js files a bundle must be newer than, relative to the root. */
  readonly sourceDirs: readonly string[];
  /** Folders inside them that the check skips, relative to the root. */
  readonly skipDirs: readonly string[];
}

/** One app's settings for the runner. */
export interface UxModelConfig {
  /** The app's name, which the usage text and the reports use. */
  readonly name: string;
  /** The app's root, relative to the config file's folder; that folder if omitted. */
  readonly root?: string;
  /** The folder, relative to the root, holding `run/` (logs, lock) and `views/` (fresh copies). */
  readonly artifacts: string;
  /** Where the app's saved views live, relative to the root. */
  readonly viewsDir: string;
  /** The views only the trace run holds, by file name. */
  readonly traceViews: readonly string[];
  /**
   * The module, relative to the root, that default-exports the app's rules (`defineUxRules` in
   * `path.ux/uxmodel`). The app's specs import it and hand it to the harness.
   */
  readonly rules?: string;
  /**
   * The module, relative to the root, that default-exports the authored model: a `Model`, or a
   * function that returns one. With it, the run starts with a static check of that model alone,
   * which needs no build and no browser, and `--only model` runs nothing else.
   */
  readonly model?: string;
  /**
   * The page that reads the app's model, for `export`: `page` is relative to the root and may
   * carry a query, and `read` is the window function that returns it, `readAppModel` if omitted.
   */
  readonly reader?: { readonly page: string; readonly read?: string };
  /**
   * The module, relative to the root, that default-exports the `ProtocolDef[]` the app's claims
   * name, for `check`. Without it `check` supplies the library's `Selection` alone.
   */
  readonly protocols?: string;
  /** Where `export` writes and `check` reads, relative to the root; under the artifacts if omitted. */
  readonly exportFile?: string;
  readonly build: BuildConfig;
  readonly specs: SpecsConfig;
  readonly projects: ProjectsConfig;
  readonly unit: UnitConfig;
  /** Folders whose files an --update can rewrite, listed after it. */
  readonly testDirs: readonly string[];
  /** The folders a report points `git diff` at after a stale view or an --update. */
  readonly diffDirs: readonly string[];
  /** Tracked paths a run restores when it dirtied them: build output and screenshots. */
  readonly restore: readonly string[];
}

/** Gives a config its type, and nothing else. */
export function defineUxModelConfig<const T extends UxModelConfig>(config: T): T {
  return config;
}

/** Where a run's logs, JSON and lock go, relative to the root. */
export const runDir = (config: UxModelConfig) => `${config.artifacts}/run`;

/** Where the specs copy each fresh view, relative to the root. */
export const viewsOut = (config: UxModelConfig) => `${config.artifacts}/views`;

/** The app's root as an absolute path, given the config file it was loaded from. */
export const configRoot = (file: string, config: UxModelConfig) =>
  path.resolve(path.dirname(file), config.root ?? ".");

/** The config has no `reader`, so there is nothing to export. */
export class NoReader extends Error {}

/** The reader page's settings, or a NoReader naming what the config lacks. */
export function readerSettings(config: UxModelConfig) {
  if (config.reader === undefined) {
    throw new NoReader(`the ${config.name} config has no reader, so there is no export`);
  }
  return { page: config.reader.page, read: config.reader.read };
}

/** Where the export file is, relative to the root, when the command line names none. */
export const exportFileOf = (config: UxModelConfig) =>
  config.exportFile ?? `${config.artifacts}/export/model.json`;

/** The config has no trace run, or no touch trace run for `--traces=all`. */
export class NoTraceRun extends Error {}

/** What the record and trace-run steps need, or a NoTraceRun naming what the config lacks. */
export function traceSettings(config: UxModelConfig, all: boolean) {
  const { traceRun, recordDir, specTraces, touchTraceRun } = config.specs;
  if (traceRun === undefined || recordDir === undefined || specTraces === undefined) {
    throw new NoTraceRun(`the ${config.name} config has no trace run, so there is no --traces`);
  }
  if (all && (touchTraceRun === undefined || config.projects.touch === undefined)) {
    throw new NoTraceRun(`the ${config.name} config has no touch trace run for --traces=all`);
  }
  return { traceRun, recordDir, specTraces, touchTraceRun };
}
