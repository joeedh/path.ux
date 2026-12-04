# Paint: visual direction

Set at the start of milestone 1. The values live in `paint/core/theme.ts`; this page gives the reasons. Read it before changing how anything looks.

## The idea

- **The only colour on screen belongs to the picture.** A person judging colour needs a neutral surround, the way painters mix on grey glass. Every surface of the chrome is a pure grey: no blue tint, no accent hue.
- **The document lies on a mid-grey well.** The well is neutral grey at about 50% lightness, so it biases a colour neither lighter nor darker. The sheet has a thin dark edge and no shadow.
- **Structure comes from value steps, not lines.** The menu bar, the area headers, the panels and the fields differ by lightness. Edges are drawn only on controls a person presses or types into.
- **Only the well stands out.** The panels, headers and controls around it are light and low in contrast.

## Palette

| Name         | Value              | Used for                                        |
| ------------ | ------------------ | ----------------------------------------------- |
| `well`       | rgb(128, 128, 128) | The surround the document lies on               |
| `chrome`     | rgb(214, 214, 214) | Panels                                          |
| `chromeDark` | rgb(198, 198, 198) | Area headers, the tab bar, the status line      |
| `gutter`     | rgb(150, 150, 150) | The border between areas                        |
| `control`    | rgb(228, 228, 228) | Buttons                                         |
| `field`      | rgb(242, 242, 242) | Text fields, slider tracks, lists, menus        |
| `edge`       | rgb(160, 160, 160) | Edges of controls                               |
| `ink`        | rgb(28, 28, 28)    | Text and icons                                  |
| `inkDim`     | rgb(102, 102, 102) | Hotkeys, the status line, disabled text         |
| `selected`   | rgb(46, 46, 46)    | The selected item's fill, with `inkOnDark` text |

- **States step by value.** Hover is one step lighter than the control (`hover`), pressed is darker (`pressed`). Text stays `ink` in both, so every library widget stays readable.
- **The selected item is inverted:** a dark fill with light text. It is used where the app draws the row itself, such as the active layer, so the mark does not depend on hue.
- **Transparency shows as grey squares** of 8 CSS pixels, rgb(204, 204, 204) and rgb(170, 170, 170). Both are close to the well's value, so the pattern reads as "nothing here" without drawing the eye.
- **The brush outline is two rings,** a dark one and a light one outside it, each at 75% opacity. One of the two shows against any colour.
- **Icons are drawn in `ink`.** The library's undo and redo tiles are coloured, so the app draws neutral ones and points the names `UNDO` and `REDO` at them.

## Type

- **One family: the system's interface face,** `system-ui, "Segoe UI", "Helvetica Neue", sans-serif`. The app loads nothing from the network, and the system face is the one each platform has tuned for small sizes on its own screens.
- **Sizes:** 13 px for controls and menus, 12 px for labels and secondary text. Titles are 12 px at weight 600. Nothing is set in capitals.
- **Text is left aligned.** Numbers sit in their fields as the library places them.

## Spacing and shape

- **Grid of 4 px.** Editor bodies are padded by 8 px (`BodyPadding`), the status line by 3 px.
- **Controls are 24 px high,** icon buttons 28 px. Corners of controls are rounded by 3 px. Areas and the document have square corners.
- **Menus** sit on `field` with a soft shadow, the only shadow in the app, because a menu floats above the work.

## Layout

```text
+--------------------------------------------------------------+
| File  Edit  ...                                    menu bar  |
+------------------------------------------+-------------------+
| [undo][redo] [paint|shape]  mode controls| Properties        |
|                                          |  Tool | Document  |
|   well                                   |                   |
|      +------------------------+          +-------------------+
|      |        document        |          | Layers            |
|      +------------------------+          |  rows, top first  |
| 91%   pointer   last refusal             |                   |
+------------------------------------------+-------------------+
```

- The canvas takes three quarters of the width. Properties sits above Layers in the right column.
- `paint/core/layout.ts` is the only code that knows this arrangement.
