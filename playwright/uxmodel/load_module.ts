import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Loads a module of the app and takes its default export. Where the app's package is not
 * `"type": "module"`, Playwright loads the file as CommonJS and the default is wrapped once more.
 */
export async function loadDefault<T>(root: string, file: string): Promise<T> {
  const module = (await import(pathToFileURL(path.resolve(root, file)).href)) as {
    default: T | { default: T };
  };
  const value = module.default;
  const wrapped = typeof value === "object" && value !== null && "default" in value;
  return (wrapped ? (value as { default: T }).default : value) as T;
}
