import {
  UIBase,
  ToolStack,
  DocumentSession,
  RichTextEditor,
  newBlockId,
  saveFile,
} from "../../../scripts/pathux";
import type {
  Container,
  IContextBase,
  LinkInfo,
  ListBoxChangeEvent,
} from "../../../scripts/pathux";
import { DocumentWidgetHost, WidgetRegistry } from "../../../scripts/widgets/richtext/plugins";
import {
  MarkdownProvider,
  markdownDocFromText,
  markdownOps,
  markdownText,
} from "../../../scripts/widgets/richtext/markdown";
import type { MdDoc, WikilinkStart } from "../../../scripts/widgets/richtext/markdown";
import { createExternalDemo } from "../../../tests/support/richtext/external_demo";
import { createFormsDemo } from "../../../tests/support/richtext/forms_demo";
import { notePlugin } from "../../../tests/support/richtext/note_plugin";
import { MARKDOWN_SAMPLE } from "../../../tests/support/richtext/markdown_sample";

/** What the sample document's `myicon2.png` loads; 16 px wide, which the resize spec counts on. */
const TINY_ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="7" fill="teal"/></svg>'
  );

/**
 * Fills the Markdown tab: an editor over the sample document on its own toolstack, with a
 * Read-only toggle, a Save button, an outline of the headings that selects one on click,
 * and a status line that shows a wikilink's target. A spec loads another document through
 * `window.__loadMarkdown`, which opens a fresh session.
 */
export function buildMarkdown(tab: Container, ctx: IContextBase) {
  // typing [[ offers the document's headings as wikilink targets
  const completeWikilink = (start: WikilinkStart) => {
    const session = editor.session;
    const anchor = editor.bridge.blockElement(start.block);
    if (session === undefined || anchor === undefined) {
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const popup = ctx.screen.popup(editor, rect.left, rect.bottom + 2, "click", undefined, window);
    const list = popup.listbox<string>();
    list.setAttribute("data-testid", "markdown-wikilink-list");
    list.style.width = "200px";
    list.style.height = "120px";
    for (const h of session.provider.headings?.(session.doc) ?? []) {
      list.addItem(session.provider.blockText(session.doc, h.block), h.block);
    }
    list.addEventListener("change", (e) => {
      const block = (e as ListBoxChangeEvent<IContextBase, string>).selection.id;
      if (block === undefined) {
        return;
      }
      // the word typed after the [[ was the query, so it goes with it; the click has taken
      // the focus, so the caret is not there to ask
      const rest = session.provider.blockText(session.doc, start.block).slice(start.offset);
      const to = start.offset + (/^[^\s\]]*/.exec(rest)?.[0].length ?? 0);
      const target = session.provider.blockText(session.doc, block);
      void editor.dispatch(markdownOps.insertWikilink(start.block, start.offset - 2, to, target));
      popup.remove();
    });
  };

  const registry = new WidgetRegistry();
  registry.register(notePlugin);
  let pluginHost: DocumentWidgetHost<MdDoc> | undefined;
  const provider = new MarkdownProvider({
    onWikilinkStart: completeWikilink,
    resolveSrc     : (src) => (src === "myicon2.png" ? TINY_ICON : undefined),
  });
  const editor = UIBase.constructElement<RichTextEditor<IContextBase, MdDoc>>(
    RichTextEditor.define().tagname,
    ctx
  );
  editor.setAttribute("data-testid", "markdown-editor");
  editor.style.width = "560px";

  tab.label("A markdown document on its own toolstack; every block kind the provider renders:");

  const controls = tab.row();
  controls.button("Open external data demo", () => {
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "max-height:85vh;overflow:auto;width:650px";
    document.body.append(dialog);
    const demo = createExternalDemo(dialog, ctx);
    const close = document.createElement("button");
    close.textContent = "Close external demo";
    close.addEventListener("click", async () => {
      if ((await demo.session.prepareSave()).status !== "ready") return;
      demo.dispose();
      dialog.close();
      dialog.remove();
    });
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    dialog.append(close);
    dialog.showModal();
  });
  controls.button("Open forms demo", () => {
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "max-height:85vh;overflow:auto;width:650px";
    document.body.append(dialog);
    const demo = createFormsDemo(dialog, ctx);
    const close = document.createElement("button");
    close.textContent = "Close forms demo";
    close.addEventListener("click", async () => {
      if (
        (await demo.session.prepareSave()).status !== "ready" ||
        (await demo.pluginSession.prepareSave()).status !== "ready" ||
        (await demo.adapters.session.prepareSave()).status !== "ready"
      )
        return;
      dialog.close();
      demo.dispose();
      dialog.remove();
    });
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    dialog.append(close);
    dialog.showModal();
  });
  const readOnly = controls.check(undefined, "Read-only");
  readOnly.setAttribute("data-testid", "markdown-readonly");
  readOnly.on_change = (value: boolean) => {
    editor.readOnly = value;
  };
  const addNote = controls.button("Insert note widget", async () => {
    const session = editor.session;
    if (!session || !pluginHost) return;
    const result = await pluginHost.insert(
      { id: newBlockId(), type: notePlugin.type, version: 1, payload: { text: "New note" } },
      session.doc.blocks.at(-1)?.id ?? null,
      ctx
    );
    if (result.status !== "applied") status.text = `Insert refused: ${result.status}`;
  });
  addNote.setAttribute("data-testid", "markdown-insert-note");
  const save = controls.button("Save", async () => {
    const session = editor.session;
    if (session !== undefined) {
      const prepared = await session.prepareSave();
      if (prepared.status !== "ready") {
        status.text = `Save blocked: ${prepared.status}`;
        return;
      }
      saveFile(session.provider.emitDocFile(session.doc), "document.md", ["md"], "text/markdown");
    }
  });
  save.setAttribute("data-testid", "markdown-save");
  const status = controls.label("");
  status.setAttribute("data-testid", "markdown-status");

  // the outline: every heading, indented by level, selecting the block on click
  const body = tab.row();
  body.style.alignItems = "flex-start";
  const side = body.col();
  side.label("Outline");
  const outline = side.listbox<string>();
  outline.setAttribute("data-testid", "markdown-outline");
  outline.style.width = "180px";
  outline.style.height = "320px";
  let outlineKey = "";
  const rebuildOutline = () => {
    const session = editor.session;
    if (session === undefined) {
      return;
    }
    const { provider: p, doc } = session;
    const headings = p.headings?.(doc) ?? [];
    const rows = headings.map((h) => [h.block, h.level, p.blockText(doc, h.block)] as const);
    const key = JSON.stringify(rows);
    if (key === outlineKey) {
      return;
    }
    outlineKey = key;
    outline.clear();
    for (const [block, level, title] of rows) {
      outline.addItem("\u00a0\u00a0".repeat(level - 1) + title, block);
    }
  };
  outline.addEventListener("change", (e) => {
    const block = (e as ListBoxChangeEvent<IContextBase, string>).selection.id;
    if (block === undefined || editor.session === undefined) {
      return;
    }
    const pos = { block, offset: 0 };
    // selecting first: focusing the root scrolls it back to wherever the caret was
    editor.select({ anchor: pos, head: pos });
    editor.scrollToBlock(block);
  });

  body.add(editor);

  const tableDemo = tab.col();
  tableDemo.label(
    "Table cells edit inline Markdown. Enter/Tab applies; Alt+arrows navigate; Shift extends cell selection."
  );
  const second = UIBase.constructElement<RichTextEditor<IContextBase, MdDoc>>("rich-text-x", ctx);
  second.setAttribute("data-testid", "markdown-second-view");
  second.style.width = "560px";
  const showSecond = tableDemo.check(undefined, "Show second view and committed source");
  showSecond.setAttribute("data-testid", "markdown-show-second");
  const comparison = tableDemo.col();
  comparison.add(second);
  const source = document.createElement("pre");
  source.setAttribute("data-testid", "markdown-source");
  source.style.cssText = "white-space:pre-wrap;max-width:560px;user-select:text";
  comparison.shadow.append(source);
  comparison.style.display = "none";
  showSecond.on_change = (value: boolean) => (comparison.style.display = value ? "" : "none");

  // a wikilink names something the app resolves; here that is the status line
  editor.addEventListener("linkclick", (e) => {
    const link = (e as CustomEvent<LinkInfo>).detail;
    if (link.kind === "wiki") {
      e.preventDefault();
      status.text = `Wikilink: ${link.target}`;
    }
  });

  let stopListening = () => {};
  const open = (text: string) => {
    if (editor.session?.pendingDrafts.length) {
      status.text = "Apply or discard drafts before replacing the document";
      return;
    }
    stopListening();
    pluginHost?.dispose();
    const session = new DocumentSession(markdownDocFromText(text), provider, new ToolStack());
    pluginHost = new DocumentWidgetHost(session, registry, {
      document : { path: "host/document.md" },
      authorize: ({ action }) => action !== "external",
    });
    editor.session = session;
    second.session = session;
    source.textContent = markdownText(session.doc);
    outlineKey = "";
    rebuildOutline();
    stopListening = session.onChange(() => {
      rebuildOutline();
      source.textContent = markdownText(session.doc);
    });
  };
  open(MARKDOWN_SAMPLE);
  window.__loadMarkdown = open;

  tab.label("A markdown property, bound through the container's textarea builder:");
  const field = tab.prop("data.markdown");
  field.setAttribute("data-testid", "markdown-field");
  field.style.width = "560px";
}
