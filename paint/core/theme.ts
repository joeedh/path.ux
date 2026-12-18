import { BoxBorder, CSSFont, getVars, instanceThemeVars } from "path.ux";
import type { ThemeRecordWithVar, VarKeys } from "path.ux";

// the paint app's theme; paint/documentation/design.md gives the reason for each value

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", sans-serif';

export const themeVars = {
  // text
  ink            : "rgba(28, 28, 28, 1)",
  // secondary text: hotkeys, the status line, disabled controls
  inkDim         : "rgba(102, 102, 102, 1)",
  // text on the dark fill that marks the selected item
  inkOnDark      : "rgba(240, 240, 240, 1)",
  // the panels
  chrome         : "rgba(214, 214, 214, 1)",
  // area headers and the tab bar, one step darker than the panels
  chromeDark     : "rgba(198, 198, 198, 1)",
  // the gutter between areas
  gutter         : "rgba(150, 150, 150, 1)",
  // buttons
  control        : "rgba(228, 228, 228, 1)",
  // text fields, slider tracks and lists, the lightest surface
  field          : "rgba(242, 242, 242, 1)",
  // edges of controls
  edge           : "rgba(160, 160, 160, 1)",
  // a control under the pointer
  hover          : "rgba(246, 246, 246, 1)",
  // a control being pressed
  pressed        : "rgba(176, 176, 176, 1)",
  // the fill of the selected item: the active layer, the open tab's marker, a checked tool
  selected       : "rgba(46, 46, 46, 1)",
  // the neutral grey the document lies on
  well           : "rgba(128, 128, 128, 1)",
  // corner rounding of controls, in pixels
  radius         : 3,
  bodyFont       : new CSSFont({ font: FONT, size: 13, color: "rgba(28, 28, 28, 1)" }),
  labelFont      : new CSSFont({ font: FONT, size: 12, color: "rgba(28, 28, 28, 1)" }),
  titleFont: new CSSFont({ font: FONT, size: 12, weight: "600", color: "rgba(28, 28, 28, 1)" }),
  dimFont        : new CSSFont({ font: FONT, size: 12, color: "rgba(102, 102, 102, 1)" }),
  // the body font, dimmed: disabled text stays the size it was, so the control keeps its size
  disabledFont   : new CSSFont({ font: FONT, size: 13, color: "rgba(102, 102, 102, 1)" }),
  darkFont       : new CSSFont({ font: FONT, size: 13, color: "rgba(240, 240, 240, 1)" }),
  // a label on the selected item's dark fill
  labelOnDarkFont: new CSSFont({ font: FONT, size: 12, color: "rgba(240, 240, 240, 1)" }),
  // the help a finger raises on a phone, read at arm's length
  touchHelpFont  : new CSSFont({ font: FONT, size: 15, color: "rgba(28, 28, 28, 1)" }),
  // a closed tab's label on a phone: dimmed, so the open tab reads by its darker label alone
  touchTabFont: new CSSFont({
    font  : FONT,
    size  : 15,
    weight: "600",
    color : "rgba(102, 102, 102, 1)",
  }),
  // a field inside a floating panel, one step lighter than the panel's own field: the document's white
  inset          : "rgba(255, 255, 255, 1)",
  // a touch slider's value and a slider panel's title, read at arm's length
  touchValueFont: new CSSFont({
    font: FONT,
    size: 15,
    weight: "600",
    color: "rgba(28, 28, 28, 1)",
  }),
  touchTitleFont: new CSSFont({
    font: FONT,
    size: 15,
    weight: "600",
    color: "rgba(28, 28, 28, 1)",
  }),
} as const;

const vars = getVars(themeVars);

export const theme = {
  base: {
    AreaHeaderBG        : vars.chromeDark,
    BoxDepressed        : vars.pressed,
    BoxHighlight        : vars.hover,
    DefaultText         : vars.bodyFont,
    LabelText           : vars.labelFont,
    TitleText           : vars.titleFont,
    "background-color"  : vars.chrome,
    "border-color"      : vars.edge,
    "border-radius"     : vars.radius,
    "focus-border-width": 2,
    oneAxisPadding      : 2,
    padding             : 1,
  },
  propLabels: {
    font: vars.labelFont,
  },
  button: {
    DefaultText        : vars.bodyFont,
    "background-color" : vars.control,
    border: BoxBorder.withVars({ color: vars.edge, radius: vars.radius, style: "solid", width: 1 }),
    height             : 24,
    width              : 24,
    margin             : 2,
    "margin-left"      : 2,
    "margin-right"     : 2,
    padding            : 1,
    highlight: {
      DefaultText       : vars.bodyFont,
      "background-color": vars.hover,
      border: BoxBorder.withVars({
        color : vars.edge,
        radius: vars.radius,
        style : "solid",
        width : 1,
      }),
    },
    pressed: {
      DefaultText       : vars.bodyFont,
      "background-color": vars.pressed,
      "border-color"    : vars.edge,
      "border-style"    : "solid",
      "border-width"    : 1,
    },
    "highlight-pressed": {
      DefaultText       : vars.bodyFont,
      "background-color": vars.pressed,
      "border-color"    : vars.edge,
      "border-style"    : "solid",
      "border-width"    : 1,
    },
    disabled: {
      DefaultText       : vars.disabledFont,
      "background-color": vars.chrome,
      "border-color"    : vars.edge,
      "border-style"    : "solid",
      "border-width"    : 1,
    },
  },
  checkbox: {
    "background-color": vars.field,
    height            : 24,
    width             : 24,
  },
  dropbox: {
    dropTextBG: vars.field,
    GlyphColor: vars.inkDim,
    height    : 24,
    width     : 32,
  },
  iconbutton: {
    "background-color": "rgba(0, 0, 0, 0)",
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
    "border-width"    : 0,
    height            : 28,
    width             : 28,
    "margin-bottom"   : 1,
    "margin-left"     : 1,
    "margin-right"    : 1,
    "margin-top"      : 1,
    padding           : 2,
    highlight: {
      "background-color": vars.hover,
      "border-color"    : vars.edge,
      "border-radius"   : vars.radius,
      "border-width"    : 1,
      height            : 28,
      width             : 28,
      "margin-bottom"   : 1,
      "margin-left"     : 1,
      "margin-right"    : 1,
      "margin-top"      : 1,
      padding           : 2,
    },
    depressed: {
      "background-color": vars.pressed,
      "border-color"    : vars.edge,
      "border-radius"   : vars.radius,
      "border-width"    : 1,
      height            : 28,
      width             : 28,
      "margin-bottom"   : 1,
      "margin-left"     : 1,
      "margin-right"    : 1,
      "margin-top"      : 1,
      padding           : 2,
    },
  },
  iconcheck: {
    "background-color": "rgba(0, 0, 0, 0)",
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
    "border-width"    : 0,
    drawCheck         : true,
    height            : 28,
    width             : 28,
    "margin-bottom"   : 1,
    "margin-left"     : 1,
    "margin-right"    : 1,
    "margin-top"      : 1,
    padding           : 2,
    highlight: {
      "background-color": vars.hover,
      "border-color"    : vars.edge,
      "border-radius"   : vars.radius,
      "border-width"    : 1,
      height            : 28,
      width             : 28,
      "margin-bottom"   : 1,
      "margin-left"     : 1,
      "margin-right"    : 1,
      "margin-top"      : 1,
      padding           : 2,
    },
    depressed: {
      "background-color": vars.field,
      "border-color"    : vars.selected,
      "border-radius"   : vars.radius,
      "border-width"    : 1,
      height            : 28,
      width             : 28,
      "margin-bottom"   : 1,
      "margin-left"     : 1,
      "margin-right"    : 1,
      "margin-top"      : 1,
      padding           : 2,
    },
  },
  label: {
    LabelText: vars.labelFont,
  },
  listbox: {
    ListActive         : vars.selected,
    ListActiveHighlight: vars.selected,
    ListHighlight      : vars.hover,
    ListActiveText     : vars.labelOnDarkFont,
    ItemHeight         : 24,
    // four rows; the list scrolls past that
    height             : 96,
    // fills the Properties editor's column
    width              : "100%",
    overflow           : "auto",
  },
  menu: {
    MenuBG          : vars.field,
    MenuBorder      : "1px solid rgba(160, 160, 160, 1)",
    MenuHighlight   : vars.chromeDark,
    MenuTextDisabled: vars.inkDim,
    MenuSeparator: {
      width             : "100%",
      height            : 1,
      padding           : 0,
      margin            : 0,
      border            : "none",
      "background-color": vars.edge,
    },
    "box-shadow"    : "0px 4px 14px rgba(0, 0, 0, 0.28)",
    MenuSpacing     : 4,
    MenuText        : vars.bodyFont,
    HotkeyText      : vars.dimFont,
    HotkeyTextColor : vars.inkDim,
    "padding-top"   : 4,
    "padding-left"  : 0,
    "padding-right" : 0,
    "padding-bottom": 4,
    item: {
      "padding-right" : 14,
      "padding-left"  : 14,
      "padding-top"   : 4,
      "padding-bottom": 4,
      border: BoxBorder.withVars({ color: "transparent", radius: 0, style: "none", width: 0 }),
    },
    "highlight-item": {
      "padding-right" : 14,
      "padding-left"  : 14,
      "padding-top"   : 4,
      "padding-bottom": 4,
      border: BoxBorder.withVars({ color: "transparent", radius: 0, style: "none", width: 0 }),
    },
  },
  // a notice is tinted with its colour at a quarter strength; the chrome has no hue, so a
  // warning or an error is told from a message by its mark, not its colour
  notification: {
    DefaultText       : vars.bodyFont,
    "background-color": vars.field,
    "border-radius"   : vars.radius,
    "border-color"    : vars.edge,
    "border-width"    : 1,
    "border-style"    : "solid",
    MessageColor      : vars.ink,
    WarningColor      : vars.ink,
    ErrorColor        : vars.ink,
  },
  numslider: {
    "arrow-color"     : "50%",
    "background-color": vars.field,
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
    height            : 22,
    width             : 120,
    highlight: {
      DefaultText       : vars.bodyFont,
      "background-color": vars.hover,
      "border-color"    : vars.edge,
      "border-style"    : "solid",
      "border-width"    : 1,
    },
    pressed: {
      DefaultText       : vars.bodyFont,
      "arrow-color"     : vars.ink,
      "background-color": vars.pressed,
      "border-color"    : vars.edge,
      "border-style"    : "solid",
      "border-width"    : 1,
    },
  },
  // a number slider on a phone: the trigger, its floating panel and the panel's bodies
  numslider_touch: {
    "background-color" : vars.control,
    "border-color"     : vars.edge,
    "border-radius"    : vars.radius,
    TriggerHeight      : 44,
    TriggerPadding     : 12,
    TriggerNameText    : vars.touchHelpFont,
    TriggerValueText   : vars.touchValueFont,
    OpenBorderColor    : vars.selected,
    OpenBorderWidth    : 2,
    ValueChipBG        : vars.field,
    ValueChipBorder    : vars.edge,
    FillHeight         : 3,
    FillColor          : vars.selected,
    FillTrackColor     : vars.chromeDark,
    GlyphColor         : vars.inkDim,
    PressedBG          : vars.pressed,
    DisabledBG         : vars.chrome,
    DisabledText       : vars.inkDim,
    PanelBG            : vars.field,
    PanelBorder: new BoxBorder({
      color : "rgba(160, 160, 160, 1)",
      radius: 3,
      style : "solid",
      width : 1,
    }),
    PanelShadow        : "0px 4px 14px rgba(0, 0, 0, 0.28)",
    PanelPadding       : 12,
    PanelRowGap        : 8,
    PanelMaxWidth      : 360,
    PanelAnchorGap     : 4,
    PanelEdge          : 8,
    TitleText          : vars.touchTitleFont,
    BigValueText: new CSSFont({
      font: FONT,
      size: 24,
      weight: "600",
      color: "rgba(28, 28, 28, 1)",
    }),
    UnitText           : new CSSFont({ font: FONT, size: 17, color: "rgba(102, 102, 102, 1)" }),
    CaptionText        : new CSSFont({ font: FONT, size: 13, color: "rgba(102, 102, 102, 1)" }),
    InsetBG            : vars.inset,
    FocusBorderColor   : vars.selected,
    ToggleBG           : vars.control,
    ToggleOnBG         : vars.selected,
    ToggleOnText       : vars.inkOnDark,
    ToggleHeight       : 36,
    ToggleHitHeight    : 44,
    StepSize           : 44,
    StepText           : new CSSFont({ font: FONT, size: 22, color: "rgba(28, 28, 28, 1)" }),
    RulerHeight        : 56,
    RulerTickSpacing   : 12,
    RulerMajorEvery    : 5,
    RulerTickColor     : vars.inkDim,
    RulerMajorTickColor: vars.ink,
    NeedleColor        : vars.ink,
    NeedleWidth        : 2,
    LimitHatchColor    : "rgba(0, 0, 0, 0.12)",
    TrackHeight        : 44,
    BarHeight          : 6,
    BarBG              : vars.chromeDark,
    BarFill            : vars.selected,
    ThumbSize          : 28,
    ThumbBorder        : vars.ink,
    ThumbBorderWidth   : 2,
  },
  numslider_simple: {
    "background-color": vars.field,
  },
  numslider_textbox: {
    "background-color": vars.field,
  },
  panel: {
    TitleBackground   : vars.chromeDark,
    TitleBorder       : vars.edge,
    TitleText         : vars.titleFont,
    "background-color": vars.chrome,
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
    "border-style"    : "solid",
    "border-width"    : 1,
    "margin-left"     : 0,
  },
  screenborder: {
    "border-inner": vars.gutter,
    "border-outer": vars.gutter,
    "border-width": 2,
  },
  strip: {
    "background-color": "rgba(0, 0, 0, 0.06)",
    "border-color"    : "rgba(0, 0, 0, 0)",
    "border-radius"   : vars.radius,
    "border-width"    : 0,
    margin            : 2,
  },
  tabs: {
    TabActive                : vars.chrome,
    TabInactive              : vars.chromeDark,
    TabHighlight             : "rgba(0, 0, 0, 0.08)",
    TabStrokeStyle1          : vars.edge,
    TabStrokeStyle2          : vars.edge,
    TabText                  : vars.bodyFont,
    TabBarRadius             : vars.radius,
    "background-color"       : vars.chromeDark,
    // a phone's tabs are a finger tall, with an X that takes a press from the tab's whole height
    TabMinHeight_mobile      : 44,
    TabSidePadding_mobile    : 12,
    TabStrokeWidth_mobile    : 3,
    TabCloseHitPadding_mobile: 14,
    TabText_mobile           : vars.touchTabFont,
    TabActiveText_mobile     : vars.ink,
  },
  textbox: {
    DefaultText       : vars.bodyFont,
    "background-color": vars.field,
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
    "border-style"    : "solid",
    "border-width"    : 1,
  },
  tooltip: {
    ToolTipText       : vars.labelFont,
    TouchText         : vars.touchHelpFont,
    touchPadding      : 10,
    "background-color": vars.field,
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
    "border-style"    : "solid",
    "border-width"    : 1,
    padding           : 5,
  },

  // the app's own editors and widgets

  paintpanel: {
    BodyPadding: 8,
  },
  // the Layers editor's list
  paintlayers: {
    // the gap between rows shows this, so rows are parted by a value step and not a line
    ListBG           : vars.chrome,
    RowBG            : vars.field,
    RowHover         : vars.hover,
    RowActiveBG      : vars.selected,
    RowText          : vars.ink,
    RowActiveText    : vars.inkOnDark,
    RowDimText       : vars.inkDim,
    RowFont          : vars.bodyFont,
    RowHeight        : 28,
    RowGap           : 1,
    RowPadding       : 4,
    ToggleSize       : 20,
    TypeIconSize     : 16,
    // a toggle in its common state is drawn faint, so the rarer state stands out down the column
    ToggleOffOpacity : 0.35,
    // a shape's row sits under its layer, indented past the two toggles
    ShapeRowHeight   : 22,
    ShapeIndent      : 52,
    ShapeRowFont     : vars.labelFont,
    // a selected shape is marked a step lighter than the active layer, so the two stay apart
    ShapeSelectedBG  : vars.pressed,
    ShapeSelectedText: vars.ink,
    // the icons are drawn in ink, so on the active row's dark fill they are turned light
    ActiveIconFilter : "invert(1)",
  },
  paintcanvas: {
    WellColor       : vars.well,
    DocumentEdge    : "rgba(0, 0, 0, 0.55)",
    StatusText      : vars.dimFont,
    StatusBG        : vars.chromeDark,
    StatusPadding   : 3,
    // between the status line's zoom, position and refusal
    StatusGap       : 16,
    // the squares shown where the document is transparent
    CheckerLight    : "rgba(204, 204, 204, 1)",
    CheckerDark     : "rgba(170, 170, 170, 1)",
    // the brush's outline: a dark ring inside a light one, so it shows on any colour
    BrushOutline    : "rgba(0, 0, 0, 0.75)",
    BrushOutlineHalo: "rgba(255, 255, 255, 0.75)",
    // a selected shape's dashed box: dark dashes on a light line, so it shows on any colour
    SelectionOutline: "rgba(0, 0, 0, 0.85)",
    SelectionHalo   : "rgba(255, 255, 255, 0.85)",
    BoxSelectFill   : "rgba(0, 0, 0, 0.06)",
    BoxSelectEdge   : "rgba(0, 0, 0, 0.7)",
    // the squares on the active shape's two corner points, in CSS pixels
    HandleSize      : 6,
    // the gap between a selected shape's stroke and its dashed box, in CSS pixels
    SelectionGap    : 4,
    // a traced outline: a light halo this wide under a dark line this wide, in CSS pixels
    OutlineHaloWidth: 3,
    OutlineWidth    : 1,
    // the dashes of a selected shape's box and of the box select, in CSS pixels
    DashLength      : 4,
    DashGap         : 3,
  },
} satisfies ThemeRecordWithVar<VarKeys<typeof vars>>;

export const instancedTheme = instanceThemeVars(theme, themeVars);
