import type { UIBase } from "path.ux";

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
