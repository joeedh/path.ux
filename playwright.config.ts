import { defineConfig, devices } from "@playwright/test";
import { PLAYWRIGHT_HOST, PLAYWRIGHT_PORT } from "./playwright/location";

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir      : "./playwright",
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly   : !!process.env.CI,
  /* Retry on CI only */
  retries      : process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI; UXMODEL_WORKERS caps them on a machine short of memory. */
  workers      : process.env.CI ? 1 : Number(process.env.UXMODEL_WORKERS) || undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter     : "html",
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    // baseURL: 'http://localhost:3000',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: "chromium",
      use : { ...devices["Desktop Chrome"] },
    },
    // the markdown spec pins caret placement in a second engine; the other specs drive CDP
    {
      name     : "firefox",
      use      : { ...devices["Desktop Firefox"] },
      testMatch: /richtext[\\/](markdown|widgets|tables|plugins|forms|external|inline)\.spec\.ts/,
    },

    // the specs written for touch, on a phone; paint starts its mobile shell (spec_traces.ts
    // gotoApp adds ?mobile=1). Mobile Safari waits for D7 of the stage 5 plan
    {
      name     : "Mobile Chrome",
      use      : { ...devices["Pixel 5"] },
      testMatch:
        /paint[\\/](pinch|shape_corner|help_guide|help_picker|tabs|slider_popup|phone_probes|phone_shell|phone_sheets|phone_tools|phone_actions|phone_commands|phone_back|phone_files|phone_help|marking_menu|uxmodel_touch|uxmodel_touch_sessions|uxmodel_touch_trace_run|uxmodel_two_shells)\.spec\.ts/,
    },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    command            : `pnpm serv ${PLAYWRIGHT_PORT}`,
    url                : PLAYWRIGHT_HOST,
    // pnpm run uxmodel sets UXMODEL_OWN_PORT when it chose the port, so a server another checkout
    // started there in the meantime fails the run instead of being tested
    reuseExistingServer: !process.env.CI && !process.env.UXMODEL_OWN_PORT,
  },
});
