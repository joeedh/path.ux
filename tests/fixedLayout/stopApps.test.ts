import { expect, test } from "vitest";
import { startApp, stopApps } from "./app";

// vitest removes the window at the end of a file, and a screen that still updates then throws

test("stopApps stops the screens of every app started", () => {
  const first = startApp(false).screen!;
  const second = startApp(true).screen!;
  expect(first.listen_timer).toBeDefined();
  expect(second.listen_timer).toBeDefined();

  stopApps();
  expect(first.listen_timer).toBeUndefined();
  expect(second.listen_timer).toBeUndefined();
});

let left: ReturnType<typeof startApp>["screen"];

test("a test that ends with its screen running", () => {
  left = startApp(false).screen;
  expect(left!.listen_timer).toBeDefined();
});

test("has it stopped before the next test", () => {
  expect(left!.listen_timer).toBeUndefined();
});
