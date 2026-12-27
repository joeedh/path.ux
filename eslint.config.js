import js from "@eslint/js";
import globals from "globals";
import { quickbuild } from "@pathtx/eslint-dispatcher";
// Off for this repo: the widget layer calls createElement deliberately. Uncomment
// this and the two lines below to lint an app that consumes path.ux.
//import preferConstructElement from "./buildtools/eslint-rules/prefer-construct-element.mjs";

//import tseslint from "typescript-eslint";
const tseslint = await quickbuild.quickBundleModule("typescript-eslint", { format: "cjs" }, true);

const eslintConfig = await quickbuild.quickBundleModule("eslint/config", { format: "cjs" }, true);
const { defineConfig, globalIgnores } = eslintConfig;
//import { defineConfig } from 'eslint/config';

import validDatapath from "./buildtools/eslint-rules/valid-datapath.mjs";
import noRawInputListeners from "./buildtools/eslint-rules/no-raw-input-listeners.mjs";

export default defineConfig([
  globalIgnores([
    "index.d.ts",
    "pathux.d.ts",
    "pathux.js",
    //old rollup config files
    "rollup*.js",
    "scripts/path-controller/util/*.js",
    "**/node_modules/**",
    "**/dist/**",
    "**/build/**",
    "generated/**",
    // Declaration output of emitTypes, which the flat config would otherwise walk.
    "types/**",
    ".tmp-types/**",
    // Deliberately-wrong data paths that validDatapathRule.test.ts lints itself.
    "tests/fixtures/valid-datapath/**",
    // the paint app's screenshots and scratch scripts, which git ignores too
    "paint/artifacts/**",
  ]),
  {
    files          : ["**/*.{js,mjs,cjs,ts,mts,cts,tsx,jsx}"],
    plugins        : { js },
    extends        : ["js/recommended"],
    languageOptions: { globals: globals.browser },
  },
  tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
  },
  {
    rules: {
      "no-unused-vars"                                            : "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          args        : "none",
          caughtErrors: "none",
        },
      ],
      "sort-imports"                                              : "off",
      "no-constant-condition"                                     : "off",
      "no-unassigned-vars"                                        : "error",
      "no-unreachable-loop"                                       : "off",
      // off during typification
      "no-unreachable"                                            : "off",
      "no-unsafe-negation"                                        : "error",
      "no-useless-assignment"                                     : "error",
      "@typescript-eslint/array-type"                             : "error",
      // off during typification
      "@typescript-eslint/no-explicit-any"                        : "off",
      "@typescript-eslint/no-this-alias"                          : "off",
      // off during typification
      "@typescript-eslint/ban-ts-comment"                         : "off",
      // off during typification
      "no-debugger"                                               : "off",
      // off during typification
      "@typescript-eslint/no-unsafe-function-type"                : "off",
      "@typescript-eslint/no-for-in-array"                        : "error",
      "@typescript-eslint/no-mixed-enums"                         : "error",
      "@typescript-eslint/no-non-null-asserted-nullish-coalescing": "error",

      // Note: you must disable the base shadow rule as it can report incorrect errors
      "no-shadow"                   : "off",
      // off during typification
      "@typescript-eslint/no-shadow": "off",

      "@typescript-eslint/no-unnecessary-boolean-literal-compare": "error",

      // Note: you must disable the base rule as it can report incorrect errors
      "no-unused-private-class-members"                   : "off",
      // off during typification
      "@typescript-eslint/no-unused-private-class-members": "off",

      "@typescript-eslint/no-useless-default-assignment": "error",
      "@typescript-eslint/prefer-includes"              : "error",
      "@typescript-eslint/prefer-optional-chain"        : "error",
      "@typescript-eslint/related-getter-setter-pairs"  : "error",
      "@typescript-eslint/no-empty-object-type"         : "off",
      "one-var"                                         : ["error", "never"],
    },
  },
  {
    plugins: {
      pathux: {
        rules: {
          "valid-datapath"        : validDatapath,
          "no-raw-input-listeners": noRawInputListeners,
          //"prefer-construct-element": preferConstructElement,
        },
      },
    },
    rules: {
      "pathux/valid-datapath": "warn",
      //"pathux/prefer-construct-element": ["error", { suffix: "-x", allow: [] }],
    },
  },
  {
    // The paint app has its own data API, catalogued by `pnpm run gen:paths:paint`.
    files: ["paint/**/*.ts"],
    rules: {
      "pathux/valid-datapath"        : ["warn", { catalogPath: "generated/paint/api-paths.json" }],
      // the paint app's raw listeners, listed rather than failed (the C15 lint)
      "pathux/no-raw-input-listeners": "warn",
    },
  },
  {
    // The showcase app has its own data API, catalogued by `pnpm run gen:paths:showcase`.
    files: ["showcase/**/*.{ts,tsx}"],
    rules: {
      "pathux/valid-datapath": ["warn", { catalogPath: "generated/showcase/api-paths.json" }],
    },
  },
  {
    // The notes fixture has its own data API, catalogued by `pnpm run gen:paths:uxconsumer`.
    files: ["uxconsumer/**/*.ts"],
    rules: {
      "pathux/valid-datapath": ["warn", { catalogPath: "generated/uxconsumer/api-paths.json" }],
    },
  },
  {
    // Build-tool CLIs run under Node, not the browser.
    files          : ["buildtools/**/*.mjs", "buildtools/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    // Dev servers and the simple example are plain scripts run under Node.
    files: [
      "serv.js",
      "serv_simple.js",
      "servers/**/*.js",
      "simple_example/**/*.js",
      "paint/*.cjs",
    ],
    languageOptions: { globals: globals.node },
    rules          : { "@typescript-eslint/no-require-imports": "off" },
  },
]);
