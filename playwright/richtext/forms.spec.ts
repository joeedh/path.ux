import { expect, test } from "@playwright/test";
import { PLAYWRIGHT_HOST } from "../location";
import { build } from "esbuild";
import type {} from "./forms_fixture";

let bundle: string;
test.beforeAll(async () => {
  bundle = (
    await build({
      entryPoints: ["playwright/richtext/forms_fixture.ts"],
      bundle     : true,
      write      : false,
      target     : "es2022",
      format     : "esm",
      external   : ["fs", "path", "electron"],
    })
  ).outputFiles[0].text;
});
test.beforeEach(async ({ page }) => {
  await page.route("**/forms.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: bundle })
  );
  await page.goto(`${PLAYWRIGHT_HOST}/playwright/richtext/forms.html`);
  await expect(
    page.locator("#native0").getByRole("textbox", { name: "name", exact: true })
  ).toBeVisible();
  await page.waitForFunction(() => !!window.forms);
});

test("opening forms is a pure read with no defaults or duplicate history", async ({ page }) => {
  expect(await page.evaluate(() => window.forms.source())).toBe(
    await page.evaluate(() => window.forms.initial)
  );
  expect(
    await page.evaluate(() => [window.forms.stack.length, window.forms.pluginStack.length])
  ).toEqual([0, 0]);
  expect(await page.evaluate(() => window.forms.pluginSource())).not.toContain('"tags"');
  await expect(page.locator("#native0 textbox-x")).toHaveCount(14);
  await expect(page.locator("#native0 .palette-control")).toHaveCount(1);
});

test("schema versions stay independent and unavailable schemas preserve payloads", async ({
  page,
}) => {
  expect(
    await page.evaluate(async () => {
      const api = window.forms;
      const current = api.provider.widgets.read(api.pluginSession.doc, "answers")!;
      const result = await api.host.update(
        current,
        { schema: { id: "character", version: 2 }, values: { id: "ada", name: "Future" } },
        api.editors[2].ctx
      );
      api.host.invalidate();
      return result.status;
    })
  ).toBe("applied");
  await expect(page.locator("#plugin0 .schema-form")).toHaveCount(0);
  expect(await page.evaluate(() => window.forms.pluginSource())).toContain(
    '"version":1,"payload":{"schema":{"id":"character","version":2}'
  );
  await page.evaluate(() => window.forms.pluginStack.undo());
  await expect(
    page.locator("#plugin0").getByRole("textbox", { name: "name", exact: true })
  ).toHaveValue("Ada");
});

test("every form button says what it does on hover", async ({ page }) => {
  const untitled = await page
    .locator("#native0")
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.filter((b) => !(b as HTMLButtonElement).title).map((b) => b.textContent)
    );
  expect(untitled).toEqual([]);
  await expect(page.locator("#native0").getByRole("button", { name: "Omit name" })).toHaveAttribute(
    "title",
    /Leave name out of the document/
  );
});

test("nested JSON controls preserve unknown authored values and omission remains explicit", async ({
  page,
}) => {
  const form = page.locator("#native0");
  await form
    .getByRole("textbox", { name: "outfits", exact: true })
    .fill('{"day":{"description":"Blue"},"night":"Green"}');
  await form.getByRole("button", { name: "Omit name", exact: true }).click();
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "unencodable",
  });
  await form.getByRole("button", { name: "Discard answers" }).click();
  await form
    .getByRole("textbox", { name: "outfits", exact: true })
    .fill('{"day":{"description":"Blue"},"night":"Green"}');
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "ready",
  });
  expect(await page.evaluate(() => window.forms.source())).toContain("unknown: [authored, value]");
  expect(await page.evaluate(() => window.forms.source())).toContain('"outfits":');
  const embedded = page.locator("#plugin0");
  const omitName = embedded.getByRole("button", { name: "Omit name", exact: true });
  await omitName.click();
  expect(await page.evaluate(() => window.forms.pluginSession.prepareSave())).toMatchObject({
    status: "unencodable",
  });
  expect(await page.evaluate(() => window.forms.pluginSource())).toContain('"name":"Ada"');
  // the button reads Keep now, and puts the required answer back
  await omitName.click();
  await embedded.getByRole("button", { name: "Omit max", exact: true }).click();
  expect(await page.evaluate(() => window.forms.pluginSession.prepareSave())).toMatchObject({
    status: "ready",
  });
  expect(await page.evaluate(() => window.forms.pluginSource())).toContain('"name":"Ada"');
  expect(await page.evaluate(() => window.forms.pluginSource())).not.toContain('"max"');
});

test("a late validator cannot accept changed answers", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const form = window.forms.standalone;
    let release: () => void = () => {};
    const validate = form.schema.validate.bind(form.schema);
    form.schema.validate = async (input) => {
      await new Promise<void>((resolve) => (release = resolve));
      return validate(input);
    };
    const pending = form.validateSubmission();
    const input = form.element.querySelector("textbox-x")!.shadowRoot!.querySelector("input")!;
    input.value = "Changed during validation";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    release();
    return pending;
  });
  expect(result).toMatchObject({
    success: false,
    issues : [{ message: expect.stringContaining("Answers changed during validation") }],
  });
});

test("native forms preserve source, focus and independent drafts through save and history", async ({
  page,
}) => {
  const input = page.locator("#native0").getByRole("textbox", { name: "name", exact: true });
  const other = page.locator("#native1").getByRole("textbox", { name: "name", exact: true });
  await input.fill("Bea");
  await input.evaluate((el) => (el as HTMLInputElement).setSelectionRange(1, 2));
  await expect(other).toHaveValue("Ada");
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "ready",
  });
  await expect(input).toBeFocused();
  expect(
    await input.evaluate((el) => [
      (el as HTMLInputElement).selectionStart,
      (el as HTMLInputElement).selectionEnd,
    ])
  ).toEqual([1, 2]);
  await expect(other).toHaveValue("Bea");
  expect(await page.evaluate(() => window.forms.source())).toBe(
    (await page.evaluate(() => window.forms.initial)).replace("'Ada'", "'Bea'")
  );
  expect(await page.evaluate(() => window.forms.stack.length)).toBe(1);
  await page.evaluate(() => window.forms.stack.undo());
  await expect(other).toHaveValue("Ada");
  await page.evaluate(() => window.forms.stack.redo());
  await expect(other).toHaveValue("Bea");
});

test("a custom field control sits in the Tab order and its input is the form's draft", async ({
  page,
}) => {
  const form = page.locator("#native0");
  const palette = form.locator(".palette-control");
  await form.getByTitle("Add a swatch").click();
  await expect(palette.getByTitle("Remove this swatch")).toHaveCount(1);
  await palette.locator("input[type=color]").evaluate((el) => {
    (el as HTMLInputElement).value = "#123456";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(form.locator(".schema-form-status")).toHaveText("Draft");
  await form.getByRole("button", { name: "Apply answers" }).click();
  expect(await page.evaluate(() => window.forms.source())).toContain('"palette": ["#123456"]');
  await expect(page.locator("#native1 .palette-control input[type=color]")).toHaveValue("#123456");

  const before = form.getByRole("button", { name: "Omit default_outfit" });
  await before.focus();
  await page.keyboard.press("Tab");
  await expect(palette.locator("input[type=color]")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(palette.getByTitle("Remove this swatch")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(form.getByTitle("Add a swatch")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(form.getByRole("button", { name: "Omit palette" })).toBeFocused();
});

test("incomplete and cross-field-invalid embedded answers stay in the draft until they pass", async ({
  page,
}) => {
  const form = page.locator("#plugin0");
  await form.getByRole("textbox", { name: "name", exact: true }).fill("");
  await form.getByRole("textbox", { name: "min", exact: true }).fill("7");
  await form.getByRole("button", { name: "Validate submission" }).click();
  await expect(form.getByRole("status")).toContainText("Name is required");
  await expect(form.getByRole("status")).toContainText("Maximum must be at least minimum");
  const before = await page.evaluate(() => window.forms.pluginSource());
  expect(await page.evaluate(() => window.forms.pluginSession.prepareSave())).toMatchObject({
    status: "unencodable",
  });
  expect(await page.evaluate(() => window.forms.pluginSource())).toBe(before);
  expect(await page.evaluate(() => window.forms.pluginStack.length)).toBe(0);
  await expect(form.getByRole("textbox", { name: "min", exact: true })).toHaveValue("7");
  const other = page.locator("#plugin1").getByRole("textbox", { name: "min", exact: true });
  await expect(other).toHaveValue("2");

  await form.getByRole("textbox", { name: "name", exact: true }).fill("Bea");
  await form.getByRole("textbox", { name: "max", exact: true }).fill("9");
  expect(await page.evaluate(() => window.forms.pluginSession.prepareSave())).toMatchObject({
    status: "ready",
  });
  expect(await page.evaluate(() => window.forms.pluginSource())).toContain('"name":"Bea"');
  expect(await page.evaluate(() => window.forms.pluginSource())).not.toContain('"tags"');
  await expect(other).toHaveValue("7");
  expect(await page.evaluate(() => window.forms.pluginStack.length)).toBe(1);
  await page.evaluate(() => window.forms.pluginStack.undo());
  await expect(form.getByRole("textbox", { name: "name", exact: true })).toHaveValue("Ada");
});

test("two views conflict instead of overwriting drafts", async ({ page }) => {
  await page.locator("#plugin0").getByRole("textbox", { name: "name", exact: true }).fill("One");
  await page.locator("#plugin1").getByRole("textbox", { name: "name", exact: true }).fill("Two");
  expect(await page.evaluate(() => window.forms.pluginSession.prepareSave())).toMatchObject({
    status: "conflict",
  });
  expect(await page.evaluate(() => window.forms.pluginStack.length)).toBe(0);
  await page.locator("#plugin0").getByRole("button", { name: "Apply answers" }).click();
  await page.locator("#plugin1").getByRole("button", { name: "Apply answers" }).click();
  await expect(page.locator("#plugin1").getByRole("status")).toContainText("changed");
  expect(await page.evaluate(() => window.forms.pluginStack.length)).toBe(1);
});

test("standalone controls use the same draft barrier and reject invalid input", async ({
  page,
}) => {
  const form = page.locator("#standalone");
  await form.getByRole("textbox", { name: "age", exact: true }).fill("-");
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "unencodable",
  });
  await form.getByRole("textbox", { name: "age", exact: true }).fill("-2");
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "unencodable",
  });
  expect(await page.evaluate(() => window.forms.standalone.validateSubmission())).toMatchObject({
    success: false,
  });
  expect(await page.evaluate(() => window.forms.stack.length)).toBe(0);
  await form.getByRole("textbox", { name: "age", exact: true }).fill("2");
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "ready",
  });
  expect(await page.evaluate(() => window.forms.standalone.validateSubmission())).toMatchObject({
    success: true,
  });
  expect(await page.evaluate(() => window.forms.stack.length)).toBe(1);
});

test("per-view read-only and session history authorization remain separate", async ({ page }) => {
  await page.evaluate(() => (window.forms.editors[0].readOnly = true));
  const first = page.locator("#native0").getByRole("textbox", { name: "name", exact: true });
  await expect(first).toHaveAttribute("readonly", "");
  await page.locator("#native1").getByRole("textbox", { name: "name", exact: true }).fill("Other");
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "ready",
  });
  await expect(first).toHaveValue("Other");
  await page.evaluate(() => window.forms.session.setWriteAllowed(false));
  expect(
    await page.evaluate(async () => {
      try {
        await window.forms.stack.undo();
        return false;
      } catch {
        return true;
      }
    })
  ).toBe(true);
  await expect(first).toHaveValue("Other");
});

test("raw drafts conflict with changed source and blur cannot overwrite it", async ({ page }) => {
  const raw = page.getByRole("textbox", { name: "Raw Markdown source" });
  const initial = await raw.inputValue();
  await raw.fill(initial.replace("Ada", "Raw draft"));
  await page
    .locator("#native0")
    .getByRole("textbox", { name: "name", exact: true })
    .fill("Form edit");
  await page.locator("#native0").getByRole("button", { name: "Apply answers" }).click();
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "conflict",
  });
  expect(await page.evaluate(() => window.forms.source())).toContain("Form edit");
  await expect(raw).toHaveValue(initial.replace("Ada", "Raw draft"));
});

test("external replacement retains detached drafts and malformed YAML remains raw", async ({
  page,
}) => {
  await page
    .locator("#native0")
    .getByRole("textbox", { name: "name", exact: true })
    .fill("Local draft");
  await page.evaluate(() => window.forms.rawReplace("---\nname: [\n---\nRaw body"));
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "refused",
  });
  expect(
    await page.evaluate(() => window.forms.session.pendingDrafts.some((d) => d.detached))
  ).toBe(true);
  expect(await page.evaluate(() => window.forms.source())).toBe("---\nname: [\n---\nRaw body");
  await expect(page.locator("#native0 .schema-form")).toHaveCount(0);
});

test("schema changes flush drafts and conflicting path tags leave raw source", async ({ page }) => {
  await page
    .locator("#native0")
    .getByRole("textbox", { name: "name", exact: true })
    .fill("Before switch");
  expect(await page.evaluate(() => window.forms.changePath("locations/pier.md"))).toMatchObject({
    status: "ready",
  });
  expect(await page.evaluate(() => window.forms.source())).toContain("Before switch");
  await expect(page.locator("#native0 .schema-form")).toHaveCount(0);
  await expect(page.locator("#forms-status")).toContainText("conflicts with its path");
  expect(await page.evaluate(() => window.forms.changePath("characters/ada.md"))).toMatchObject({
    status: "ready",
  });
  await expect(
    page.locator("#native0").getByRole("textbox", { name: "name", exact: true })
  ).toHaveValue("Before switch");
});

test("save preparation preserves disk conflicts and later local edits stay dirty", async ({
  page,
}) => {
  await page
    .locator("#native0")
    .getByRole("textbox", { name: "name", exact: true })
    .fill("Unsaved");
  await page.evaluate(() => window.forms.externalDiskWrite());
  expect(await page.evaluate(() => window.forms.save())).toBe("disk-conflict");
  expect(await page.evaluate(() => window.forms.disk().seenHash)).toBe(1);
  expect(await page.evaluate(() => window.forms.source())).toContain("Unsaved");
});

test("a successful earlier save does not mark later edits as saved", async ({ page }) => {
  expect(
    await page.evaluate(async () => {
      window.forms.setSaveHook(async () => {
        const block = window.forms.session.doc.blocks[1].id;
        await window.forms.session.dispatch(
          {
            type: "insertText",
            at  : { anchor: { block, offset: 0 }, head: { block, offset: 0 } },
            text: "New ",
          },
          window.forms.editors[0].ctx
        );
      });
      return window.forms.save();
    })
  ).toBe("saved");
  expect(
    await page.evaluate(() => window.forms.disk().savedRevision < window.forms.session.revision)
  ).toBe(true);
  await expect(page.locator("#forms-status")).toContainText("newer edits remain unsaved");
});

test("composition blocks save until the field finishes and rendered values stay text", async ({
  page,
}) => {
  const input = page.locator("#native0").getByRole("textbox", { name: "name", exact: true });
  await input.fill("<img src=x onerror=alert(1)>");
  await input.dispatchEvent("compositionstart", { bubbles: true, composed: true });
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "refused",
  });
  await input.dispatchEvent("compositionend", { bubbles: true, composed: true });
  expect(await page.evaluate(() => window.forms.session.prepareSave())).toMatchObject({
    status: "ready",
  });
  await expect(page.locator("#native0 .schema-form img")).toHaveCount(0);
});

for (const [index, id] of ["nstruct", "declarative"].entries()) {
  test(`${id} adapter shares values while retaining independent drafts`, async ({ page }) => {
    const form = page.locator("#adapter0 .schema-form").nth(index);
    const other = page.locator("#adapter1 .schema-form").nth(index);
    await expect(form.getByRole("textbox", { name: "name", exact: true })).toHaveValue("Ada");
    expect(await page.evaluate(() => window.forms.adapters.stack.length)).toBe(0);
    await form.getByRole("textbox", { name: "age", exact: true }).fill("-1");
    await expect(other.getByRole("textbox", { name: "age", exact: true })).toHaveValue("32");
    await form.getByRole("button", { name: "Validate submission" }).click();
    await expect(form.getByRole("status")).toContainText("outside schema bounds");
    expect(await page.evaluate(() => window.forms.adapters.session.prepareSave())).toMatchObject({
      status: "unencodable",
    });
    await expect(other.getByRole("textbox", { name: "age", exact: true })).toHaveValue("32");
    expect(await page.evaluate(() => window.forms.adapters.stack.length)).toBe(0);
    await form.getByRole("textbox", { name: "age", exact: true }).fill("33");
    expect(await page.evaluate(() => window.forms.adapters.session.prepareSave())).toMatchObject({
      status: "ready",
    });
    await expect(other.getByRole("textbox", { name: "age", exact: true })).toHaveValue("33");
    expect(await page.evaluate(() => window.forms.adapters.stack.length)).toBe(1);
    expect(await page.evaluate(() => window.forms.adapters.source())).toContain(
      '"unknown":"retained"'
    );
  });
  test(`${id} schema migration flushes drafts and undo restores schema and values`, async ({
    page,
  }) => {
    const form = page.locator("#adapter0 .schema-form").nth(index);
    await form.getByRole("textbox", { name: "name", exact: true }).fill("Bea");
    expect(await page.evaluate((id) => window.forms.adapters.migrate(id), id)).toBe("applied");
    await expect(form.getByRole("textbox", { name: "displayName", exact: true })).toHaveValue(
      "Bea"
    );
    await expect(
      page
        .locator("#adapter1 .schema-form")
        .nth(index)
        .getByRole("textbox", { name: "displayName", exact: true })
    ).toHaveValue("Bea");
    expect(await page.evaluate(() => window.forms.adapters.stack.length)).toBe(2);
    await page.evaluate(() => window.forms.adapters.stack.undo());
    await expect(form.getByRole("textbox", { name: "displayName", exact: true })).toHaveCount(0);
    await expect(form.getByRole("textbox", { name: "name", exact: true })).toHaveValue("Bea");
    await page.evaluate(() => window.forms.adapters.stack.redo());
    await expect(form.getByRole("textbox", { name: "displayName", exact: true })).toHaveValue(
      "Bea"
    );
    expect(await page.evaluate(() => window.forms.adapters.conversions())).toBe(1);
    expect(
      await page.evaluate(
        (id) =>
          window.forms.adapters.provider.widgets.read(window.forms.adapters.session.doc, id)!.record
            .version,
        id
      )
    ).toBe(1);
  });
  test(`${id} unencodable drafts prevent migration and remain recoverable`, async ({ page }) => {
    const form = page.locator("#adapter0 .schema-form").nth(index);
    await form.getByRole("textbox", { name: "age", exact: true }).fill("-");
    expect(await page.evaluate((id) => window.forms.adapters.migrate(id), id)).toBe("unencodable");
    expect(
      await page.evaluate(() => [
        window.forms.adapters.conversions(),
        window.forms.adapters.stack.length,
      ])
    ).toEqual([0, 0]);
    await expect(form.getByRole("textbox", { name: "age", exact: true })).toHaveValue("-");
    await form.getByRole("button", { name: "Discard answers" }).click();
    expect(await page.evaluate((id) => window.forms.adapters.migrate(id), id)).toBe("applied");
  });
}

test("unrecognized embedded code is inert and a registered implementation is required", async ({
  page,
}) => {
  expect(
    await page.evaluate(async () => {
      const api = window.forms.adapters;
      const before = api.provider.widgets.read(api.session.doc, "declarative")!;
      return (
        await api.host.update(
          before,
          {
            schema: {
              embedded: {
                format : "pathux.form-schema",
                version: 1,
                root   : { kind: "object", fields: {}, transform: "window.executed = true" },
              },
            },
            values: {},
          },
          api.editors[0].ctx
        )
      ).status;
    })
  ).toBe("applied");
  await expect(page.locator("#adapter0 .schema-form")).toHaveCount(1);
  expect(await page.evaluate(() => "executed" in window)).toBe(false);
  expect(await page.evaluate(() => window.forms.adapters.source())).toContain(
    "window.executed = true"
  );
  await page.evaluate(async () => {
    const api = window.forms.adapters;
    const before = api.provider.widgets.read(api.session.doc, "declarative")!;
    await api.host.update(
      before,
      {
        schema: { id: "intake", version: 1 },
        values: { name: "Host", age: 3, active: true, tags: [] },
      },
      api.editors[0].ctx
    );
  });
  await expect(
    page
      .locator("#adapter0 .schema-form")
      .nth(1)
      .getByRole("textbox", { name: "name", exact: true })
  ).toHaveValue("Host");
});

test("adapter migration conflicts and history obey shared session authorization", async ({
  page,
}) => {
  const first = page
    .locator("#adapter0 .schema-form")
    .first()
    .getByRole("textbox", { name: "name", exact: true });
  const second = page
    .locator("#adapter1 .schema-form")
    .first()
    .getByRole("textbox", { name: "name", exact: true });
  await first.fill("First");
  await second.fill("Second");
  expect(await page.evaluate(() => window.forms.adapters.migrate("nstruct"))).toBe("conflict");
  await page
    .locator("#adapter1 .schema-form")
    .first()
    .getByRole("button", { name: "Discard answers" })
    .click();
  expect(await page.evaluate(() => window.forms.adapters.migrate("nstruct"))).toBe("applied");
  const source = await page.evaluate(() => window.forms.adapters.source());
  const result = await page.evaluate(async () => {
    const api = window.forms.adapters;
    api.session.setWriteAllowed(false);
    try {
      await api.stack.undo();
    } catch {
      // Refusal preserves the shared history cursor
    }
    return {
      source   : api.source(),
      cursor   : api.stack.cur,
      migration: await api.migrate("declarative"),
    };
  });
  expect(result.source).toBe(source);
  expect(result.cursor).toBe(1);
  expect(result.migration).toBe("refused");
  await page.evaluate(() => window.forms.adapters.session.setWriteAllowed(true));
  await page.evaluate(() => window.forms.adapters.stack.undo());
  await expect(
    page
      .locator("#adapter0 .schema-form")
      .first()
      .getByRole("textbox", { name: "displayName", exact: true })
  ).toHaveCount(0);
});

test("schema migrations preserve incomplete answers and stale prepared changes refuse", async ({
  page,
}) => {
  // a document can hold answers the form would refuse, written by another app or by hand
  expect(
    await page.evaluate(async () => {
      const api = window.forms.adapters;
      const snapshot = api.provider.widgets.read(api.session.doc, "nstruct")!;
      const result = await api.host.update(
        snapshot,
        { schema: { id: "intake", version: 1 }, values: { age: 32 } },
        api.editors[0].ctx
      );
      return result.status;
    })
  ).toBe("applied");
  expect(await page.evaluate(() => window.forms.adapters.migrate("nstruct"))).toBe("applied");
  expect(
    await page.evaluate(() => {
      const api = window.forms.adapters;
      const data = api.provider.widgets.read(api.session.doc, "nstruct")!.record.payload as {
        values: Record<string, unknown>;
      };
      return [Object.hasOwn(data.values, "name"), Object.hasOwn(data.values, "displayName")];
    })
  ).toEqual([false, false]);
  const result = await page.evaluate(async () => {
    const api = window.forms.adapters;
    const snapshot = api.provider.widgets.read(api.session.doc, "declarative")!;
    const stale = api.host.prepareUpdate(snapshot, {
      schema: { id: "intake", version: 2 },
      values: { name: "Stale" },
    });
    await api.host.update(
      snapshot,
      { schema: { id: "intake", version: 1 }, values: { name: "Latest" } },
      api.editors[0].ctx
    );
    const before = api.source();
    const cursor = api.stack.cur;
    const update = await api.session.command(stale, api.editors[0].ctx);
    return {
      status         : update.status,
      unchanged      : api.source() === before,
      cursorUnchanged: cursor === api.stack.cur,
    };
  });
  expect(result).toEqual({ status: "refused", unchanged: true, cursorUnchanged: true });
});
