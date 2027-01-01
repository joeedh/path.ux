import type { IContextBase } from "../../core/context_base";
import type { CSSFont } from "../../core/cssfont";
import { LEVEL_PILL_TEXT, levelOf } from "./levels";
import type { DescentWalk } from "./levels";
import type { NodeGraphView } from "./nodegraphview";

/**
 * The crumb trail — Graph ▸ group ▸ group, each a text button back to that
 * level — followed by a pill naming the level, and the level band on the canvas.
 */
export function buildCrumbs<CTX extends IContextBase>(
  view: NodeGraphView<CTX>,
  row: HTMLElement,
  walk: DescentWalk
): void {
  row.textContent = "";
  row.style.background = view.getDefault("CrumbBG") as string;

  const font = view.getDefault("CrumbFont") as CSSFont;
  const activeFont = view.getDefault("CrumbActiveFont") as CSSFont;
  const names = ["Graph", ...walk.steps.map((s) => s.node.getUIName())];

  names.forEach((name, depth) => {
    if (depth > 0) {
      const sep = document.createElement("span");
      sep.textContent = "▸";
      sep.style.cssText = `font: ${font.genCSS()}; color: ${font.color}; opacity: 0.5; padding: 0 2px;`;
      row.appendChild(sep);
    }

    const last = depth === names.length - 1;
    const btn = document.createElement("button");
    btn.className = "nodeeditor-crumb";
    btn.textContent = name;
    btn.title = depth === 0 ? "Show the root graph" : `Go back to ${name}`;
    btn.style.cssText = "background: none; border: none; padding: 0 2px; cursor: pointer;";
    btn.style.font = (last ? activeFont : font).genCSS();
    btn.style.color = (last ? activeFont : font).color;
    btn.addEventListener("click", () => void view.popTo(depth));
    row.appendChild(btn);
  });

  const level = levelOf(walk);
  if (level.kind === "root") {
    view.panzoom.style.outline = "";
    return;
  }

  const color = view.getDefault(
    level.kind === "definition" ? "LevelDefinitionColor" : "LevelInstanceColor"
  ) as string;

  const pill = document.createElement("span");
  pill.className = "nodeeditor-level-pill";
  pill.textContent = LEVEL_PILL_TEXT[level.kind];
  pill.style.cssText =
    `margin-left: 8px; padding: 0 8px; border-radius: 9px; border: 1px solid ${color}; ` +
    `font: ${font.genCSS()}; color: ${color}; white-space: nowrap;`;
  row.appendChild(pill);

  if (level.kind === "definition") {
    pill.title = "Changes here are saved to the group's definition and reach every instance of it";
  } else if (level.def !== undefined) {
    pill.title = "This instance's own values; its structure belongs to the definition";
    const edit = document.createElement("button");
    edit.className = "nodeeditor-crumb";
    edit.textContent = "edit the definition";
    edit.title = "Open this group's definition, where its structure is edited";
    edit.style.cssText =
      `background: none; border: none; padding: 0 6px; cursor: pointer; ` +
      `font: ${font.genCSS()}; color: ${color}; text-decoration: underline;`;
    edit.addEventListener("click", () => void view.enterDefinition(level.node));
    row.appendChild(edit);
  } else {
    pill.title =
      "The definition is not loaded at this depth; edit it from the graph that holds this group";
  }

  // The level band: an inset outline on the canvas, at the edges where it does not compete with the frames.
  view.panzoom.style.outline = `2px solid ${color}`;
  view.panzoom.style.outlineOffset = "-2px";
}
