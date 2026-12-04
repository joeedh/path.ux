import type { Container, IContextBase, UIBase } from "path.ux";

/**
 * Fills an editor's area with its container and adds a padded column for the editor's
 * contents below the header. The padding is the theme's `BodyPadding`.
 */
export function makeEditorBody<CTX extends IContextBase>(
  editor: UIBase<CTX>,
  container: Container<CTX>
): Container<CTX> {
  container.style.height = "100%";
  container.background = editor.getDefault("background-color") as string;

  const body = container.col();
  const pad = editor.getDefault("BodyPadding") as number;
  body.style.padding = `${pad}px`;
  body.style.boxSizing = "border-box";
  body.style.width = "100%";
  return body;
}
