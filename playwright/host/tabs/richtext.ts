import {
  UIBase,
  ToolStack,
  DocumentSession,
  PlainProvider,
  RichTextEditor,
  newBlockId,
  plainDocFromLines,
} from "../../../scripts/pathux";
import type { Container, IContextBase, PlainDoc, RefusedDetail } from "../../../scripts/pathux";

/**
 * Fills the Rich Text tab: two editors over one document on a toolstack of its own, so
 * Ctrl+Z inside either undoes the document rather than the app and each shows the other's
 * edits, and a third over a second document on the app's toolstack.
 */
export function buildRichText(tab: Container, ctx: IContextBase) {
  const provider = new PlainProvider();
  const makeEditor = (session: DocumentSession<PlainDoc>, testid: string) => {
    const editor = UIBase.constructElement<RichTextEditor<IContextBase, PlainDoc>>(
      RichTextEditor.define().tagname,
      ctx
    );
    editor.setAttribute("data-testid", testid);
    editor.style.width = "420px";
    editor.session = session;
    editor.addEventListener("refused", (e) => {
      const { inputType } = (e as CustomEvent<RefusedDetail>).detail;
      console.warn("rich text input refused:", inputType);
    });

    tab.add(editor);
    return editor;
  };

  tab.label(
    "Composition (IME and dead-key input, including accents) lands in the document as an ordinary edit."
  );

  const shared = new DocumentSession(
    plainDocFromLines(["Hello, world.", "A second paragraph to edit.", ""], () => newBlockId()),
    provider,
    new ToolStack()
  );
  tab.label("Two editors over one document, on the document's own toolstack:");
  makeEditor(shared, "richtext-editor");
  makeEditor(shared, "richtext-editor-2");

  const appDoc = new DocumentSession(
    plainDocFromLines(["On the app's toolstack.", ""], () => newBlockId()),
    provider,
    ctx.toolstack
  );
  tab.label("One editor on the app's toolstack, so Edit > Undo undoes it too:");
  makeEditor(appDoc, "richtext-editor-app");

  tab.label("A rich text property, bound through the container's textarea builder:");
  const field = tab.prop("data.text");
  field.setAttribute("data-testid", "richtext-field");
  field.style.width = "420px";
}
