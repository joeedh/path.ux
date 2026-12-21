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
- **Settings are as wide as their pane,** on the desktop and in the phone's sheet: the lists, the
  panels, the text boxes and, on a phone, the sliders. They follow the pane when it is resized. A
  slider on the desktop keeps the library's fixed width, in every editor.
- **The falloff curve is a square,** as wide as the settings, up to 256 px on the desktop and 480 px
  on a phone. The library draws the curve to the longer side, so a wide, low canvas would cut it.
- **A text box draws one border** (`InputBorderWidth` in the theme is 0). The library draws a second
  one round the input inside the box.
- **Menus** sit on `field` with a soft shadow, the only shadow in the app, because a menu floats above the work.

## Lists

- **The layer list** (`paintlayers` in the theme) has one row a layer, top first, 28 px high. Rows sit 1 px apart on the panel colour, so a value step parts them rather than a line.
- **A row reads left to right:** visibility, lock, the layer's type, the name. The toggles are 20 px and the type icon 16 px, so the toggles read as the things to press.
- **A toggle in its usual state is faint** (35 % opacity): a visible layer's eye and an unlocked layer's lock. A hidden or locked layer's icon is full strength, so the exceptions stand out down the column. A hidden layer's name is dimmed as well.
- **The active row is the dark `selected` fill with light text and inverted icons,** the same mark as the checked tool button. The active brush in the brush list takes the same fill, with `ListActiveText` giving it light text.
- **A vector layer's shapes** follow its row, top first, as 22 px rows indented past the two toggles, named by kind and id ("Rectangle 3"). A triangle at the end of the layer's row closes them.
- **A selected shape's row takes the `pressed` grey with dark text,** a step short of the active layer's dark fill. A shape is selected only on the active layer, so the two marks sit together, and the lighter one keeps them apart.
- **Under the list** are the active layer's opacity and the layer commands. The commands are short words (Raster, Vector, Duplicate, Delete, Up, Down, Clear), because their full names are in the Layer menu and in each button's tooltip.
- **The brush list** is four rows high and scrolls past that. It shows scrollbars only when it overflows.

## Notices

- **A notice is tinted with the ink colour at a quarter strength,** whatever its kind (`notification` in the theme). The library's green, yellow and red would be the only hues in the chrome.
- **A warning or an error carries the library's mark, and a message does not,** so the kinds are told apart without colour.
- **The check box's tick is the app's own ink tile.** The library's light tick faded into the light box, so a checked box read as a disabled one.

## Marks on the canvas

- **Every mark on the canvas is dark on light,** so it shows on any colour the picture holds: a dark line or dash laid on a light one. The brush's outline is a dark ring inside a light one.
- **A selected shape gets a dashed box** 4 px clear of its stroke. An outline traced on the shape would vanish into a dark stroke.
- **The active shape adds 6 px squares** on its two corner points, which are the numbers the Tool tab edits. On a phone they are 10 px, since a finger can take hold of them.
- **A corner square can be dragged** with the select tool, up to 8 px across and down from the
  corner's stroke, or 22 px for a finger. The corner moves by as much as the pointer does and stays the same corner when it passes
  the other one. A press that does not move picks what lies under the corner.
- **The middle of a shape always moves the whole shape.** Within a press's reach of a shape's middle
  (6 px, or 22 px for a finger) its corners give way, however small it is. A small shape is resized
  from outside that circle.
- **Over a corner the cursor is a diagonal arrow** along the shape's diagonal, and over the rest of the
  shape it is the move cross.
- **The selection box** is a dashed line over a 6 % dark wash.
- **A shape being drawn** is shown in the new-shape style, with a dark line on a light one along its outline.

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

## The help picker's guide

- **A card explains the picker when it is turned on,** over the top of the canvas. It holds a small
  moving picture and three lines: how to read about a control, that the next one works the same way,
  and what stops the picker.
- **The picture is the app in miniature:** two controls, a finger or the mouse's arrow that rests on
  each in turn while a help text rises over it, and the press that stops the picker. Each line of
  words lights up as the picture does it.
- **The card is dark.** Its fill is that of the selected item, and help texts are light, so the two
  look different.
- **The picture plays twice, 7.5 seconds each time, and then rests** on the first control with its
  help up and every line lit. Someone who asked their system for less motion sees only that.
- **On a phone the last line names the file name at the top,** because the canvas and nearly every
  other place has help of its own, and a press there stops nothing. The file name is in reach with
  either sheet open.
- **No press lands on the card.** The picker finds the control under it, and the card is hidden while
  any help is up.
- **It goes once some help was read,** which is help that stayed up for 0.6 seconds, and with the
  picker. Quicker help, as when the mouse crosses the tool bar, brings it back.
- **After two runs in which help was read it no longer comes by itself.** The count is kept with the
  user's settings. Help > Show the Help Guide brings it back, and on a phone that row is in the list
  of commands.
- **A screen reader hears the three lines** as a status, and the picture is hidden from it.
- **The desktop starts the picker from Help > Read About a Control,** since its headers have no help
  button.

## The phone

The touch shell (`paint/index.html?mobile=1`, or any page whose first pointer is a finger) keeps the
same palette, type and marks. It differs in size and in where things stand. Its values are in the
theme classes `phonebar`, `phonetile`, `phonebox`, `phoneboxdark`, `commandsheet` and `markingmenu`.

```text
+-----------------------------+
| ≡  Untitled  Not saved    ? |  top bar
|                             |
|            well             |
|      +---------------+      |
|      |   document    |      |
|      +---------------+      |
| 91%                         |  status
| [Radius 12] [Strength 1] [■]|  context row, or the selection's actions
| [Draw ]  Props  Layers  ↶ ↷ |  main bar
+-----------------------------+
```

- **Targets are at least 44 px** on their shorter side, and a command's row is 48 px high. Text a
  person reads is 15 px, and notes under it 13 px.
- **What is used most is under the thumb.** The tool, the sheets, Undo and Redo are along the bottom.
  The file's name and the list of every command are at the top.
- **One thing floats at a time,** except a slider's panel over the sheet it was opened from. Sheets
  leave the context row and the main bar uncovered, so a brush can be changed and tried in one go.
- **A thing that covers the canvas rises from the bottom edge** under a grip, with rounded top corners
  and a soft shadow. Only the command sheet and a question dim what is behind them, since the press
  that closes them goes no further.
- **Selected is still the dark fill.** It marks the tile of the open sheet, the group chip in view, the
  mode in the picker and the slot under the finger in the marking menu.
- **A control that cannot act stays in its place and goes dim.** In a list its reason stands under its
  name. Elsewhere a tap on it shows the reason above the finger, which covers less there.
- **A command has its word** beside or under its icon, in the bars, the lists and the marking menu. A
  finger has no tooltip to ask. An icon stands alone only for help, the list of commands, closing and
  raising a sheet, and the toggles of a row.
- **No hotkeys are shown,** since a phone has no keys.
