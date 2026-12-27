/**
 * The path a client asks to learn that the server is up. It has a module of its own, apart from the
 * server, because playwright.ts reads it and Playwright cannot load a file that uses import.meta
 * as CommonJS, which is how it loads this one for an app whose package is not a module.
 */
export const READY_PATH = "/__ready";
