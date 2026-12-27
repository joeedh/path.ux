import type { Container, IContextBase, UIBase } from "path.ux";

/**
 * Fills a section's area with its container and adds a padded column below the header for the
 * section's contents. The column scrolls when it is taller than the area.
 */
export function sectionBody<CTX extends IContextBase>(
  editor: UIBase<CTX>,
  container: Container<CTX>
): Container<CTX> {
  container.style.height = "100%";
  container.style.overflowY = "auto";
  container.background = editor.getDefault("background-color") as string;

  const body = container.col();
  const pad = editor.getDefault("BodyPadding") as number;
  body.style.padding = `${pad}px`;
  body.style.boxSizing = "border-box";
  body.style.width = "100%";
  return body;
}
