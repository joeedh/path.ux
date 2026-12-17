// how the tab widget reads its theme; internal, since ui_tabs.ts imports it and the barrel does not
// re-export it

/**
 * Reads a theme flag the way `movable-tabs` is read: a boolean or a number as itself, a string
 * by whether it says "true", and anything missing as `fallback`.
 */
export function themeFlag(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value === "boolean" || typeof value === "number") {
    return !!value;
  }
  return String(value).toLowerCase() === "true";
}
