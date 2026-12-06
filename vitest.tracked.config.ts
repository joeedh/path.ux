import { configDefaults, defineConfig, mergeConfig } from "vitest/config";

import base from "./vitest.config";

// `pnpm run test:tracked`: the unit suite with tool activity tracking on in every file, leaving
// out the files that turn tracking on and off themselves
export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: [
        ...configDefaults.exclude,
        "tests/toolActivity*.test.ts",
        "tests/toolMacroFaults_pinned.test.ts",
      ],
      setupFiles: ["tests/trackingOn.setup.ts"],
    },
  })
);
