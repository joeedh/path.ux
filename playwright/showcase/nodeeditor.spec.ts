import { expect, test, type Page } from "@playwright/test";
import { openShowcase } from "./open";
import { memoryPickers, openSection, run, type ShowcaseWindow } from "./app";

const EDITOR = "showcase-node-editor-x";

async function openEditor(page: Page) {
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.addInitScript(memoryPickers);
  await openShowcase(page);
  await openSection(page, EDITOR);
  await expect(page.getByText("Display 14.00")).toBeVisible();
}

/** The centers of the Multiply node's output dot and of the one Display input with no link. */
function dotCenters(page: Page) {
  return page.evaluate(() => {
    type Dot = { getBoundingClientRect(): DOMRect };
    type Frame = {
      node: { def: { typeName: string }; inputs: Record<string, { edges: unknown[] }> };
      terminalDot(key: string, dir: string): Dot;
    };
    const sareas = (window as unknown as ShowcaseWindow).C.screen.sareas;
    const editor = sareas.find((s) => s.area?.tagName.toLowerCase() === "showcase-node-editor-x")!
      .area as unknown as { view: { frames: Map<unknown, Frame> } };
    const frames = [...editor.view.frames.values()];

    const multiply = frames.find((f) => f.node.def.typeName === "MultiplyNode")!;
    const display = frames.find(
      (f) => f.node.def.typeName === "DisplayNode" && f.node.inputs.in.edges.length === 0
    )!;
    const center = (dot: Dot) => {
      const r = dot.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    return {
      from: center(multiply.terminalDot("out", "out")),
      to  : center(display.terminalDot("in", "in")),
    };
  });
}

test.describe("the showcase node editor", () => {
  test("opens on a graph whose values are evaluated, group included", async ({ page }) => {
    await openEditor(page);

    // (3 + 4) * 2, and (3 + 4) * 10 + 1 through the scale_offset group
    await expect(page.getByText("Display 14.00")).toBeVisible();
    await expect(page.getByText("Display 71.00")).toBeVisible();
    await expect(page.getByText("scale_offset")).toBeVisible();
  });

  test("adds a node from the Add menu, links it by a drag, then undoes and redoes", async ({
    page,
  }) => {
    await openEditor(page);

    await page.getByTestId("showcase-add-menu").click();
    await page.getByText("Display 0.00").click();
    await expect(page.getByText("Display 0.00")).toBeVisible();

    const { from, to } = await dotCenters(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();

    // the new Display now shows the Multiply's 14, so two Displays read it
    await expect(page.getByText("Display 14.00")).toHaveCount(2);

    await page.evaluate(() => (window as unknown as ShowcaseWindow).C.toolstack.undo());
    await expect(page.getByText("Display 14.00")).toHaveCount(1);
    await expect(page.getByText("Display 0.00")).toBeVisible();

    await page.evaluate(() => (window as unknown as ShowcaseWindow).C.toolstack.redo());
    await expect(page.getByText("Display 14.00")).toHaveCount(2);
  });

  test("Save then Open restores the graph and the group definition", async ({ page }) => {
    await openEditor(page);

    await page.getByTestId("showcase-add-menu").click();
    await page.getByText("Display 0.00").click();
    await expect(page.getByText("Display 0.00")).toBeVisible();

    await run(page, "app.save()");
    await run(page, "app.new()");
    await expect(page.getByText("Display 0.00")).toHaveCount(0);

    await run(page, "app.open()");
    await expect(page.getByText("Display 0.00")).toBeVisible();
    await expect(page.getByText("Display 14.00")).toBeVisible();
    await expect(page.getByText("Display 71.00")).toBeVisible();

    const refs = await page.evaluate(() =>
      (window as unknown as { C: { doc: { groups: { ref: string }[] } } }).C.doc.groups.map(
        (g) => g.ref
      )
    );
    expect(refs).toEqual(["scale_offset"]);
  });
});
