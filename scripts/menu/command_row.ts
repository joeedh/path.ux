import { UIBase } from "../core/ui_base";
import type { UIBaseDefinition } from "../core/ui_base";
import { iconmanager } from "../core/base/ui_icons";
import { ensureMeta, PathToolMeta, StdUXMeta } from "../core/base/ui_meta_tags";
import { resolveRefusal } from "../core/base/ui_base_props";
import { t } from "../core/theme_schema";
import { followCanRun, hasOwnCanRun } from "../core/utils/tool_can_run";
import type { IContextBase } from "../core/context_base";
import type { CSSFont } from "../core/cssfont";
import type { ToolOp } from "../path-controller/toolsys/toolop";
import { explainDisabledTouch } from "../widgets/disabled_touch";
import { css, el, fontCSS, themeNum } from "../widgets/numslider/panel_parts";
import type { TemplateRow } from "./template_row";

// One command of a command sheet. The barrel does not export this module

/** What an app says about a command beside its template row. */
export interface CommandInfo {
  /** The icon before the name, in place of the tool's own. */
  icon?: number;
  /** A name for where no group title stands over the row, such as "Select All" for "All". */
  label?: string;
  /** The help text, for two rows of one tool whose own description tells neither from the other. */
  description?: string;
  /** A line under the name. It is asked for again at every update, so it may follow the model. */
  note?: string;
}

/** The commands a user pinned to the top of a sheet. */
export interface CommandPins {
  list(): readonly string[];
  toggle(toolpath: string): void;
}

/** What a row needs of the sheet it is in. */
export interface CommandRowHost {
  readonly describe: ((toolpath: string) => CommandInfo | undefined) | undefined;
  readonly pins: CommandPins | undefined;
  run(toolpath: string): void;
}

/**
 * A command as a row: its icon and name, a note or the reason it cannot run under them, and a
 * star that pins it. As a `pill` it is the icon and name alone. It follows the command's
 * `canRun`; a press on a refused row runs nothing and shows the reason above the finger.
 */
export class CommandRow<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "CommandRow"
> {
  row: TemplateRow | undefined;
  host: CommandRowHost | undefined;
  pill = false;
  /** Whether no group title stands over the row, so it shows the name that stands alone. */
  alone = false;
  private box = el("div");
  private iconEl = el("div");
  private lines = el("div");
  private nameEl = el("div");
  private noteEl = el("div");
  private star = el("button");
  private pressed = false;
  private drawn = "";

  constructor() {
    super();
    this.lines.append(this.nameEl, this.noteEl);
    this.star.type = "button";
    this.star.appendChild(starGlyph());
    this.box.append(this.iconEl, this.lines, this.star);
    this.shadow.appendChild(this.box);
    this._bind();
    explainDisabledTouch(this);
  }

  static define(): UIBaseDefinition {
    return {
      tagname: "command-row-x",
      style  : "commandsheet",
      theme: {
        RowHeight   : t.number,
        RowPadding  : t.number,
        RowGap      : t.number,
        RowIconSize : t.number,
        NameText    : t.font,
        NoteText    : t.font,
        ReasonText  : t.font,
        DisabledText: t.color,
        DisabledIcon: t.number,
        PillBG      : t.color,
        PillBorder  : t.color,
        PressedBG   : t.color,
        StarColor   : t.color,
        StarOnColor : t.color,
        StarSize    : t.number,
      },
    };
  }

  /** Makes a row for `row` in the sheet `host`. */
  static make<CTX extends IContextBase>(
    host: CommandRowHost & UIBase<CTX, unknown, string>,
    row: TemplateRow,
    pill: boolean,
    alone = pill
  ): CommandRow<CTX> {
    const out = UIBase.createElement("command-row-x") as unknown as CommandRow<CTX>;
    out.host = host;
    out.row = row;
    out.pill = pill;
    out.alone = alone;
    // set once, since the sheet's search hides a row through it
    out.style.display = pill ? "inline-block" : "block";
    out.ctx = host.ctx;
    out.parentWidget = host as never;
    const paths = { fullPath: row.toolpath, classPath: row.def.toolpath };
    ensureMeta(out, StdUXMeta).tools.push(new PathToolMeta(row.toolpath, undefined, paths));
    return out;
  }

  init() {
    super.init();
    const row = this.row;
    if (!row) {
      return;
    }
    const info = this.host?.describe?.(row.toolpath);
    this.description = info?.description ?? row.def.description ?? row.def.uiname;
    this.tabIndex = 0;
    this.setAttribute("role", "button");
    const cls = this.ctx.api.parseToolPath(row.toolpath) as unknown as typeof ToolOp | undefined;
    if (cls && hasOwnCanRun(cls)) {
      followCanRun(this, cls, (ctx) => ctx.api.createTool(ctx, row.toolpath) as never);
    }
    this.draw();
  }

  /** The name, the note and the tool's description, for a search to look in. */
  get searchText(): string {
    const row = this.row!;
    const info = this.host?.describe?.(row.toolpath);
    return [
      row.label,
      info?.label,
      info?.note,
      info?.description,
      row.def.uiname,
      row.def.description,
    ]
      .filter((s) => s !== undefined)
      .join("\n")
      .toLowerCase();
  }

  private _bind() {
    const press = (down: boolean) => () => {
      this.pressed = down && !this.disabled;
      this.draw();
    };
    this.addEventListener("pointerdown", press(true));
    this.addEventListener("pointerup", press(false));
    this.addEventListener("pointercancel", press(false));
    this.addEventListener("pointerleave", press(false));
    // the browser sends no click for a press that became a scroll
    this.addEventListener("click", () => this._act());
    this.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        this._act();
      }
    });

    const star = this.star;
    for (const type of ["pointerdown", "pointerup", "keydown"]) {
      star.addEventListener(type, (e) => e.stopPropagation());
    }
    star.addEventListener("click", (e) => {
      e.stopPropagation();
      this.host?.pins?.toggle(this.row!.toolpath);
      this.draw();
    });
  }

  private _act() {
    if (!this.disabled && this.row) {
      this.host?.run(this.row.toolpath);
    }
  }

  update() {
    super.update();
    this.draw();
  }

  setCSS() {
    super.setCSS();
    this.drawn = "";
    this.draw();
  }

  /** Draws the row from its command's state, when that changed. */
  draw() {
    const { row, host, pill } = this;
    if (!row || !host) {
      return;
    }
    const info = host.describe?.(row.toolpath);
    const { disabled, pressed } = this;
    const refusal = disabled ? resolveRefusal(this) : undefined;
    const note = sentence(refusal?.reason) ?? info?.note ?? "";
    const name = (this.alone ? info?.label : undefined) ?? row.label;
    const icon = info?.icon ?? row.def.icon ?? -1;
    const pinned = !!host.pins?.list().includes(row.toolpath);
    const key = [name, note, icon, disabled, pressed, pinned].join("\n");
    if (key === this.drawn) {
      return;
    }
    this.drawn = key;

    const ink = (font: string) => (this.getDefault(font) as CSSFont | undefined)?.color ?? "";
    const dim = String(this.getDefault("DisabledText"));
    const rest = pill ? String(this.getDefault("PillBG")) : "transparent";
    const height = themeNum(this, "RowHeight", 48);
    const padding = themeNum(this, "RowPadding", 12);
    css(this.box, {
      display     : "flex",
      alignItems  : "center",
      boxSizing   : "border-box",
      gap         : themeNum(this, "RowGap", 12) + "px",
      minHeight   : (pill ? Math.min(height, 44) : height) + "px",
      padding     : `0 ${pill ? padding : 0}px 0 ${padding}px`,
      background  : pressed ? String(this.getDefault("PressedBG")) : rest,
      border      : pill ? `1px solid ${this.getDefault("PillBorder")}` : "none",
      borderRadius: pill ? height + "px" : "0",
      cursor      : disabled ? "default" : "pointer",
      userSelect  : "none",
    });
    css(this.lines, { flex: "1 1 auto", minWidth: "0", padding: "4px 0" });
    css(this.nameEl, {
      font      : fontCSS(this, "NameText"),
      color     : disabled ? dim : ink("NameText"),
      whiteSpace: pill ? "nowrap" : "",
    });
    // the reason a command refuses reads stronger than its name, which is dim
    const noteFont = refusal ? "ReasonText" : "NoteText";
    css(this.noteEl, {
      display: note && !pill ? "block" : "none",
      font   : fontCSS(this, noteFont),
      color  : ink(noteFont),
    });
    this.nameEl.textContent = name;
    this.noteEl.textContent = note;

    const size = themeNum(this, "RowIconSize", 24);
    css(this.iconEl, {
      display: icon >= 0 ? "block" : "none",
      flex   : "0 0 auto",
      width  : size + "px",
      height : size + "px",
      opacity: disabled ? String(this.getDefault("DisabledIcon")) : "1",
    });
    if (icon >= 0) {
      iconmanager.setCSS(icon, this.iconEl, 1, size);
    }
    this._drawStar(pinned, name);
    this.setAttribute("aria-label", name);
    this.setAttribute("aria-disabled", String(disabled));
  }

  private _drawStar(pinned: boolean, name: string) {
    const star = this.star;
    const size = themeNum(this, "StarSize", 44);
    const color = String(this.getDefault(pinned ? "StarOnColor" : "StarColor"));
    css(star, {
      display       : this.host?.pins && !this.pill ? "flex" : "none",
      alignItems    : "center",
      justifyContent: "center",
      flex          : "0 0 auto",
      width         : size + "px",
      height        : size + "px",
      padding       : "0",
      background    : "transparent",
      border        : "none",
      stroke        : color,
      fill          : pinned ? color : "none",
    });
    star.setAttribute("aria-pressed", String(pinned));
    star.setAttribute("aria-label", pinned ? `Unpin ${name}` : `Pin ${name}`);
    star.title = pinned ? "Take this off the top of the list" : "Keep this at the top of the list";
  }
}
UIBase.internalRegister(CommandRow);

/** `reason` with a final period, which some of the library's own reasons leave out. */
function sentence(reason: string | undefined): string | undefined {
  return reason === undefined || /[.!?]$/.test(reason) ? reason : reason + ".";
}

/** A small line drawing from one path, in the colour its parent's stroke gives. */
export function glyph(d: string, size = 20): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);
  return svg;
}

function starGlyph() {
  return glyph("M10 2.5l2.3 4.9 5.2.7-3.8 3.7.9 5.3-4.6-2.5-4.6 2.5.9-5.3L2.5 8.1l5.2-.7z");
}
