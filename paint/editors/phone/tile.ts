import type { Container, CSSFont, IconButton, IContextBase, Label, UIBase } from "path.ux";

/** A main bar tile: a library icon button over a short word, the whole tile pressable. */
export interface PhoneTile<CTX extends IContextBase = IContextBase> {
  readonly tile: Container<CTX>;
  readonly button: IconButton<CTX>;
  readonly word: Label<CTX>;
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
  make: (tile: Container<CTX>) => IconButton<CTX> | undefined
): PhoneTile<CTX> | undefined {
  const tile = bar.col();
  tile.noMarginsOrPadding();
  const button = make(tile);
  if (!button) {
    tile.remove();
    return undefined;
  }
  barButton(button, "phonetile");

  const word = tile.label(text);
  word.style.pointerEvents = "none";
  word.style.textAlign = "center";
  word.style.whiteSpace = "nowrap";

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

  const out = { tile, button, word, owner };
  syncTile(out);
  return out;
}

/**
 * Dims a tile's word while its button is disabled, as the button dims its glyph, and draws the
 * tile dark while `selected`, as the tile of an open sheet is.
 */
export function syncTile<CTX extends IContextBase>(tile: PhoneTile<CTX>, selected = false) {
  const { owner, button, word } = tile;
  let key = button.disabled ? "TileTextDisabled" : "TileText";
  if (selected) {
    key = "TileSelectedText";
  }
  const font = owner.getDefault(key) as CSSFont;
  if (word.font !== font) {
    word.font = font;
  }
  const background = selected ? (owner.getDefault("TileSelectedBG") as string) : "";
  if (tile.tile.style.background !== background) {
    tile.tile.style.background = background;
    tile.tile.setAttribute("aria-pressed", selected ? "true" : "false");
    // the glyph is drawn dark on a light sheet, so a dark tile turns it light
    button.style.filter = selected ? (owner.getDefault("TileSelectedFilter") as string) : "";
  }
}
