import type { Page } from "@playwright/test";

import { screenPasses } from "./app";

type MainBarWindow = {
  C: {
    screen: {
      sareas: {
        area?: {
          constructor: { define(): { areaname: string } };
          sheets?: { show(name: string): void };
        };
      }[];
    };
  };
};

/**
 * Opens the phone's sheet `name` ("properties" or "layers"), as its main bar tile does, for a
 * spec that works on the editor inside it.
 */
export async function openPhoneSheet(page: Page, name: "properties" | "layers") {
  await page.waitForFunction(() =>
    (window as unknown as Partial<MainBarWindow>).C?.screen?.sareas.some(
      (s) => s.area?.constructor.define().areaname === "paint_phone_main_bar"
    )
  );
  await page.evaluate((name) => {
    const bar = (window as unknown as MainBarWindow).C.screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_phone_main_bar"
    )!.area!;
    bar.sheets!.show(name);
  }, name);
  await screenPasses(page, 3);
}
