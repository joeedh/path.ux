// What pnpm run uxmodel needs to know about the app it checks: where its specs, views and bundles
// are, and what its build and unit steps are. Paint's is paint/uxmodel.config.ts

/** The app's own specs, as paths relative to the checkout root. */
export interface SpecsConfig {
  /** The gate specs that run in the desktop project, in order. */
  readonly desktop: readonly string[];
  /** The gate specs that run in the touch project. */
  readonly touch: readonly string[];
  /** The spec that writes the schema view the notification test reads. */
  readonly schema: string;
  /** The rule run over recorded traces, desktop and touch. */
  readonly traceRun: string;
  readonly touchTraceRun: string;
  /** The folder of specs that the record run records. */
  readonly recordDir: string;
  /** Where the record run puts the traces, emptied before it starts. */
  readonly specTraces: string;
}

/** The Playwright projects the gate runs in. */
export interface ProjectsConfig {
  readonly desktop: string;
  readonly touch: string;
}

/** The unit step, and the one test that reads a view the specs write. */
export interface UnitConfig {
  /** Vitest filters, paths relative to the root. */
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
}

/** One app's settings for the runner. */
export interface UxModelConfig {
  /** The app's name, which the usage text and the reports use. */
  readonly name: string;
  /** The folder, relative to the root, holding `run/` (logs, lock) and `views/` (fresh copies). */
  readonly artifacts: string;
  /** Where the app's saved views live, relative to the root. */
  readonly viewsDir: string;
  /** The views only the trace run holds, by file name. */
  readonly traceViews: readonly string[];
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
