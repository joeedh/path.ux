import {
  AreaFlags,
  simple,
  UIBase,
  type ContextLike,
  type CSSFont,
  type DataAPI,
  type DataStruct,
  type IContextBase,
  type Label,
} from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import { openCommands } from "./command_list";
import { barButton } from "./tile";

/** The flags both phone bars carry: no header, no tab bar, never collapsed, not in a menu. */
export const PHONE_BAR_FLAGS =
  AreaFlags.HIDDEN |
  AreaFlags.NO_HEADER |
  AreaFlags.NO_SWITCHER |
  AreaFlags.NO_HEADER_CONTEXT_MENU |
  AreaFlags.NO_COLLAPSE;

/** The name a remembered file shows: the platform's file name, or "Untitled" with none. */
export function fileNameOf(ref: unknown): string {
  // a platform's FilePath carries `filename`; a path string is cut to its last part
  const raw =
    typeof ref === "string"
      ? ref
      : typeof ref === "object" && ref !== null && "filename" in ref
        ? (ref as { filename: unknown }).filename
        : undefined;
  if (typeof raw === "string" && raw !== "") {
    return raw.split(/[\\/]/).pop() || raw;
  }
  return "Untitled";
}

interface TopBarCtx {
  state?: { currentFileRef: unknown };
  api: DataAPI;
}

/**
 * The phone's top bar: the commands button, the document's name and whether it is saved,
 * passing notices, and the help button.
 */
export class PhoneTopBar<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.PhoneTopBar {
}
`;

  private _name: Label<CTX> | undefined;
  private _state: Label<CTX> | undefined;
  private _shown = "";

  static define() {
    return {
      tagname    : "paint-phone-top-bar-x",
      areaname   : "paint_phone_top_bar",
      uiname     : "Top Bar",
      description: "The document's name, the commands and help",
      icon       : -1,
      style      : "phonebar",
      flag       : PHONE_BAR_FLAGS,
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    return st;
  }

  constructor() {
    super();
    this.borderLock = 1 | 2 | 4 | 8;
    this.areaDragToolEnabled = false;
  }

  init() {
    super.init();

    const height = this.getDefault("TopBarHeight") as number;
    this.minSize[1] = this.maxSize[1] = height;

    const con = this.container;
    con.noMarginsOrPadding();
    con.background = this.getDefault("BarBG") as string;
    Object.assign(con.style, { height: "100%", boxSizing: "border-box" });

    const row = con.row();
    row.noMarginsOrPadding();
    Object.assign(row.style, {
      width     : "100%",
      height    : "100%",
      alignItems: "center",
      gap       : `${this.getDefault("BarGap") as number}px`,
      padding   : `0px ${this.getDefault("BarPadding") as number}px`,
      boxSizing : "border-box",
    });

    const commands = barButton(
      row.iconbutton(PaintIcons.MENU, "Commands: every command, by group", () =>
        openCommands(this as unknown as UIBase)
      )
    );
    commands.setAttribute("data-commands-button", "");

    const names = row.row();
    names.noMarginsOrPadding();
    Object.assign(names.style, {
      flexGrow  : "1",
      minWidth  : "0px",
      alignItems: "baseline",
      overflow  : "hidden",
      gap       : `${this.getDefault("NameGap") as number}px`,
      padding   : `0px ${this.getDefault("NameGap") as number}px`,
    });
    this._name = names.label("");
    this._state = names.label("");
    this._name.font = this.getDefault("NameText") as CSSFont;
    this._state.font = this.getDefault("StateText") as CSSFont;
    this._name.style.whiteSpace = this._state.style.whiteSpace = "nowrap";

    // notices such as "File saved" show here, since the phone has no area header
    row.noteframe();
    barButton(row.helppicker() as never);
  }

  update() {
    super.update();

    const ctx = this.ctx as unknown as TopBarCtx | undefined;
    if (!ctx || !this._name || !this._state) {
      return;
    }
    const name = fileNameOf(ctx.state?.currentFileRef);
    const unsaved = ctx.api.getValue(ctx as unknown as ContextLike, "doc.unsaved") === true;
    const shown = `${name}\n${unsaved}`;
    if (shown !== this._shown) {
      this._shown = shown;
      this._name.text = name;
      this._state.text = unsaved ? "Not saved" : "";
    }
  }

  copy() {
    return UIBase.createElement(PhoneTopBar.define().tagname) as PhoneTopBar<CTX>;
  }
}

simple.Editor.register(PhoneTopBar);
