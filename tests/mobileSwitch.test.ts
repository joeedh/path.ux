import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import cconst, { isMobileUI } from "../scripts/config/const";
import * as util from "../scripts/path-controller/util/util";
import { _doMobileDefault } from "../scripts/core/base/ui_base_theme_lookup";
import { IconManager } from "../scripts/core/base/ui_icons";
import { theme, type ThemeRecord } from "../scripts/core/ui_theme";

// One switch decides the touch shell: cconst.mobile, which an app sets as a start argument, with
// "auto" asking the user agent. Every part of the library that acts on "mobile" reads it

const elem = undefined as never;

afterEach(() => {
  cconst.mobile = "auto";
  (theme.base as ThemeRecord).mobileSizeMultiplier = 1.0;
});

describe("isMobileUI", () => {
  test("true and false override the user agent", () => {
    cconst.mobile = true;
    expect(isMobileUI()).toBe(true);
    cconst.mobile = false;
    expect(isMobileUI()).toBe(false);
  });

  test('"auto" follows the user agent', () => {
    cconst.mobile = "auto";
    expect(isMobileUI()).toBe(util.isMobile());
  });

  test("the start arguments set it", () => {
    cconst.loadConstants({ mobile: true });
    expect(isMobileUI()).toBe(true);
  });
});

describe("the library reads the switch", () => {
  test("a theme lookup takes the _mobile key only under the switch", () => {
    const record = { TabPadding: 0, TabPadding_mobile: 20 };
    cconst.mobile = false;
    expect(_doMobileDefault(elem, "TabPadding", 0, record)).toBe(0);
    cconst.mobile = true;
    expect(_doMobileDefault(elem, "TabPadding", 0, record)).toBe(20);
  });

  test("a missing key stays missing under the switch, so a fallback still applies", () => {
    cconst.mobile = true;
    (theme.base as ThemeRecord).mobileSizeMultiplier = 2;
    expect(_doMobileDefault(elem, "border-width", undefined, {})).toBeUndefined();
    expect(_doMobileDefault(elem, "border-width", 1, {})).toBe(2);
  });

  test("an icon manager built under the switch scales its draw size by the theme", () => {
    (theme.base as ThemeRecord).mobileSizeMultiplier = 2;
    cconst.mobile = false;
    expect(new IconManager([null], [[32, 16]]).iconsheets[0].drawsize).toBe(16);
    cconst.mobile = true;
    expect(new IconManager([null], [[32, 16]]).iconsheets[0].drawsize).toBe(32);
  });

  test("nothing in scripts/ asks the user agent directly", () => {
    const root = path.resolve(__dirname, "../scripts");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(file);
        } else if (
          /\.ts$/.test(entry.name) &&
          /util\.isMobile\(\)/.test(fs.readFileSync(file, "utf8"))
        ) {
          found.push(path.relative(root, file).replace(/\\/g, "/"));
        }
      }
    };
    walk(root);
    // the switch itself is the one reader
    expect(found).toEqual(["config/const.ts"]);
  });
});
