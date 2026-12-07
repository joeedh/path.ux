import { UIBase } from "path.ux";

// The text of a tool button set after container.tool built it, which takes no tooltip of its own;
// each takes the button tool() returned, or undefined when there was no tool to build

/** Sets the tooltip of `button`, with `hotkey` on a line of its own as `tool()` writes it. */
export function setButtonText(
  button: UIBase | undefined,
  description: string,
  hotkey?: string
): void {
  if (button !== undefined) {
    button.description = hotkey === undefined ? description : `${description}\n\tHotkey: ${hotkey}`;
  }
}

/** Replaces the hotkey text `tool()` wrote in the tooltip of `button`, keeping its description. */
export function setHotkeyText(button: UIBase | undefined, hotkey: string): void {
  if (button !== undefined) {
    setButtonText(button, (button.description ?? "").split("\n")[0], hotkey);
  }
}

/**
 * Gives each icon button of the strip `prop(path, PackFlags.USE_ICONS)` built its item's own
 * description. The library's icon buttons show the item's name instead (fix list, library faults).
 */
export function describeIconEnum(strip: UIBase, path: string): void {
  const ctx = strip.ctx;
  const prop = ctx?.api.resolvePath(ctx, path)?.prop as
    { descriptions?: Record<string, string> } | undefined;
  for (const child of Array.from(strip.shadow.children)) {
    const key = /\[(\w+)\]$/.exec(child.getAttribute("datapath") ?? "")?.[1];
    const text = key === undefined ? undefined : prop?.descriptions?.[key];
    if (child instanceof UIBase && text !== undefined) {
      child.description = text;
    }
  }
}
