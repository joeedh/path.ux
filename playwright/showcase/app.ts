import type { Page } from "@playwright/test";

interface SareaLike {
  area?: { tagName: string };
  switchEditor(cls: unknown): void;
}

/** What a spec reads of the showcase through `window.C`. */
export type ShowcaseWindow = Window & {
  C: {
    doc: Record<string, unknown>;
    screen: { sareas: SareaLike[] };
    api: {
      execTool(ctx: unknown, path: string): Promise<unknown>;
      setValue(ctx: unknown, path: string, value: unknown): void;
    };
    toolstack: { undo(): void; redo(): void };
  };
  __files: Map<string, Blob>;
};

/** Switches the About area to the section whose tag is `tagname`, and waits for it to appear. */
export async function openSection(page: Page, tagname: string) {
  await page.waitForFunction(() => (window as unknown as ShowcaseWindow).C?.screen?.sareas.length);
  await page.evaluate((tag) => {
    const cls = customElements.get(tag);
    const sareas = (window as unknown as ShowcaseWindow).C.screen.sareas;
    const target = sareas.find((s) => s.area?.tagName.toLowerCase() === "showcase-about-x");
    target!.switchEditor(cls);
  }, tagname);
  await page.locator(tagname).waitFor();
}

/** Runs a toolpath such as "app.save()" through the data API, as a menu row does. */
export function run(page: Page, path: string) {
  return page.evaluate(
    (p) =>
      (window as unknown as ShowcaseWindow).C.api.execTool(
        (window as unknown as ShowcaseWindow).C,
        p
      ),
    path
  );
}

/** Replaces the File System Access pickers with ones that keep files in memory. */
export function memoryPickers() {
  const win = window as unknown as ShowcaseWindow;
  win.__files = new Map();

  const handle = (name: string) => ({
    name,
    getFile       : async () => new File([win.__files.get(name) ?? new Blob()], name),
    createWritable: async () => {
      const parts: BlobPart[] = [];
      return {
        write: async (data: BlobPart) => {
          parts.push(data);
        },
        close: async () => {
          win.__files.set(name, new Blob(parts));
        },
      };
    },
  });

  Object.assign(window, {
    showSaveFilePicker: async () => handle("showcase.showcase"),
    showOpenFilePicker: async () => [handle("showcase.showcase")],
  });
}
