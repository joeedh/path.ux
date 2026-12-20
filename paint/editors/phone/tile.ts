import type { Container, CSSFont, IconButton, IContextBase, Label, UIBase } from "path.ux";

/** A main bar tile: a library icon button over a short word, the whole tile pressable. */
export interface PhoneTile<CTX extends IContextBase = IContextBase> {
  readonly tile: Container<CTX>;
  readonly button: IconButton<CTX>;
  readonly word: Label<CTX>;
  /** A second line under the word, beside the icon, as the tool tile's mode is. */
  readonly sub?: Label<CTX>;
  /** The bar whose `phonebar` theme values the tile reads. */
  readonly owner: UIBase<CTX>;
}

/**
 * Makes `button` a bar control, drawn by the style class `cls`: `phonebar` sizes it for a finger,
 * `phonetile` for the inside of a tile.
 */
export function barButton<CTX extends IContextBase>(
  button: IconButton<CTX>,
  cls: "phonebar" | "phonetile" = "phonebar"
) {
  button.overrideClass(cls);
  button.setCSS();
  return button;
}

/**
 * Builds a tile in `bar` around the button `make` adds, with `text` under it. A press on the
 * word or the tile's padding presses the button, so the whole tile is one target. `owner` is
 * the bar editor, whose style class holds the tile's sizes and fonts.
 */
export function phoneTile<CTX extends IContextBase>(
  owner: UIBase<CTX>,
  bar: Container<CTX>,
  text: string,
  make: (tile: Container<CTX>) => IconButton<CTX> | undefined,
  subText?: string
): PhoneTile<CTX> | undefined {
  // a tile with a second line puts its two lines beside the icon
  const tile = subText === undefined ? bar.col() : bar.row();
  tile.noMarginsOrPadding();
  const button = make(tile);
  if (!button) {
    tile.remove();
    return undefined;
  }
  barButton(button, "phonetile");

  const lines = subText === undefined ? tile : tile.col();
  lines.noMarginsOrPadding();
  const word = lines.label(text);
  const sub = subText === undefined ? undefined : lines.label(subText);
  for (const label of [word, sub]) {
    if (label) {
      label.style.pointerEvents = "none";
      label.style.textAlign = subText === undefined ? "center" : "left";
      label.style.whiteSpace = "nowrap";
    }
  }
  if (sub) {
    lines.style.pointerEvents = "none";
    tile.style.gap = `${owner.getDefault("NameGap") as number}px`;
    tile.style.border = `1px solid ${owner.getDefault("border-color") as string}`;
  }

  const px = (key: string) => `${owner.getDefault(key) as number}px`;
  Object.assign(tile.style, {
    alignItems    : "center",
    justifyContent: "center",
    minWidth      : px("TileMinWidth"),
    height        : px("TileHeight"),
    padding       : `0px ${px("TilePadding")}`,
    borderRadius  : px("border-radius"),
    boxSizing     : "border-box",
    flexShrink    : "0",
  });

  // raw-listener: forwards a press on the tile's word to its button, which does the work
  tile.addEventListener("click", (e: Event) => {
    if (!e.composedPath().includes(button as unknown as EventTarget)) {
      button.click();
    }
  });

  const out = { tile, button, word, sub, owner };
  syncTile(out);
  return out;
}

/**
 * Dims a tile's word while its button is disabled, as the button dims its glyph, gives the tile
 * its button's help text, and draws it dark while `selected`, as the tile of an open sheet is.
 */
export function syncTile<CTX extends IContextBase>(tile: PhoneTile<CTX>, selected = false) {
  const { owner, button, word, sub } = tile;
  // the help picker reads what is under the finger, which is mostly the word and the padding
  if (tile.tile.title !== button.title) {
    tile.tile.title = button.title;
  }
  let key = button.disabled ? "TileTextDisabled" : "TileText";
  if (sub) {
    key = selected ? "ToolNameOnText" : "ToolNameText";
  } else if (selected) {
    key = "TileSelectedText";
  }
  setFont(word, owner.getDefault(key) as CSSFont);
  if (sub) {
    setFont(sub, owner.getDefault(selected ? "ToolModeOnText" : "ToolModeText") as CSSFont);
  }
  // a two-line tile is framed as a control while it is not chosen
  const rest = sub ? (owner.getDefault("ToolTileBG") as string) : "";
  const background = selected ? (owner.getDefault("TileSelectedBG") as string) : rest;
  if (tile.tile.style.background !== background) {
    tile.tile.style.background = background;
    tile.tile.setAttribute("aria-pressed", selected ? "true" : "false");
    // the glyph is drawn dark on a light sheet, so a dark tile turns it light
    button.style.filter = selected ? (owner.getDefault("TileSelectedFilter") as string) : "";
  }
}

function setFont<CTX extends IContextBase>(label: Label<CTX>, font: CSSFont) {
  if (label.font !== font) {
    label.font = font;
  }
}
