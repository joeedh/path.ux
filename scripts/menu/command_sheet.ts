import { UIBase } from "../core/ui_base";
import type { UIBaseDefinition } from "../core/ui_base";
import { t } from "../core/theme_schema";
import type { IContextBase } from "../core/context_base";
import type { CSSFont } from "../core/cssfont";
import { activityOn, clearToolRoute, setToolRoute } from "../path-controller/toolsys/activity";
import { reportIfRefused } from "../path-controller/toolsys/refusal";
import * as util from "../path-controller/util/util";
import { css, el, fontCSS, themeNum } from "../widgets/numslider/panel_parts";
import type { TextBox } from "../widgets/ui_textbox";
import { CommandRow, glyph, type CommandInfo, type CommandPins } from "./command_row";
import { SEP, type MenuTemplate } from "./menu_types";
import { readTemplateRow, type TemplateRow } from "./template_row";

/** A group of commands, its rows a menu template's. One with no name shows no title. */
interface CommandSheetGroup {
  readonly name: string;
  readonly rows: MenuTemplate;
}

/** A group as the sheet holds it: its title, its box of rows, and the rows. */
interface BuiltGroup {
  name: string;
  section: HTMLElement;
  title: HTMLElement;
  list: HTMLElement;
  rows: CommandRow[];
}

/**
 * An application's commands as a list for a finger: the groups of its menus under their titles,
 * with a search field, a chip that jumps to each group, and the commands the user pinned on top.
 * Fill it with `setGroups` and put it in a popup. It fires a cancelable `commandrun` event
 * (`detail: { toolpath }`) just before it runs a command, where the app closes the popup.
 */
export class CommandSheet<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "CommandSheet"
> {
  /** An icon, a name for outside its group, and a note for a command, by toolpath. */
  describe: ((toolpath: string) => CommandInfo | undefined) | undefined;
  /** The pinned commands. Without it the rows have no star. */
  pins: CommandPins | undefined;
  /** Whether the search field, the group chips and the pinned commands on top are shown. */
  searchable = true;

  private searchBox = el("div");
  private field: TextBox<CTX> | undefined;
  private chips = el("div");
  private list = el("div");
  private pinned = el("div");
  private pinnedTitle = el("div");
  private pinnedRows = el("div");
  private empty = el("div");
  private spacer = el("div");
  private groups: readonly CommandSheetGroup[] = [];
  private built: BuiltGroup[] = [];
  private pinnedKey = "";
  private query = "";
  private activeChip = -1;

  constructor() {
    super();
    this.searchBox.appendChild(glyph("M9 3a6 6 0 100 12A6 6 0 009 3zM13.5 13.5L17 17"));
    this.pinnedTitle.textContent = "Pinned";
    this.pinned.append(this.pinnedTitle, this.pinnedRows);
    this.list.append(this.pinned, this.empty);
    this.list.setAttribute("data-command-list", "");
    this.shadow.append(this.searchBox, this.chips, this.list);
    this.list.addEventListener("scroll", () => this._markChip(), { passive: true });
  }

  static define(): UIBaseDefinition {
    return {
      tagname: "command-sheet-x",
      style  : "commandsheet",
      theme: {
        SectionGap  : t.number,
        SectionInset: t.number,
        TitleText   : t.font,
        ListBG      : t.color,
        ListBorder  : t.color,
        ListRadius  : t.number,
        RowLine     : t.color,
        FieldBG     : t.color,
        FieldHeight : t.number,
        FieldGlyph  : t.color,
        ChipHeight  : t.number,
        ChipBG      : t.color,
        ChipText    : t.font,
        ChipOnBG    : t.color,
        ChipOnText  : t.font,
        PillBorder  : t.color,
        NoteText    : t.font,
      },
    };
  }

  /**
   * Shows `groups`. A toolpath row becomes a command, read as `createMenu` reads it. A separator
   * is left out, and so is any other entry, with a warning, since it names no command.
   */
  setGroups(groups: readonly CommandSheetGroup[]): this {
    this.groups = groups;
    if (this.ctx) {
      this._build();
    }
    return this;
  }

  init() {
    super.init();
    this._makeField();
    this._build();
    this.setCSS();
  }

  private _makeField() {
    const field = (this.field = UIBase.createElement("textbox-x") as unknown as TextBox<CTX>);
    field.ctx = this.ctx;
    field.parentWidget = this as never;
    // the box around it is the field's frame, so it draws none of its own
    field.overrideDefault("background-color", "rgba(0,0,0,0)");
    field.overrideDefault("border-width", 0);
    field.overrideDefault("DefaultText", this.getDefault("ChipText"));
    this.searchBox.appendChild(field);
    field.checkInit();
    field.dom.placeholder = "Search commands";
    field.dom.setAttribute("aria-label", "Search commands");
    field.description = "Search the commands by name and by what they do";
    field.dom.addEventListener("input", () => this.search(field.dom.value));
  }

  private _read(item: string): TemplateRow | undefined {
    try {
      // a sheet shows no hotkeys, so none is looked up
      return readTemplateRow(this.ctx, item, () => undefined);
    } catch (error: unknown) {
      console.warn(`CommandSheet: no tool answers to "${item}"`, error);
      return undefined;
    }
  }

  private _build() {
    for (const group of this.built) {
      group.section.remove();
    }
    this.built = this.groups.map((group) => {
      const section = el("div");
      const title = el("div");
      const list = el("div");
      title.textContent = group.name;
      section.setAttribute("data-command-group", group.name);
      section.append(title, list);
      this.list.appendChild(section);
      const rows: CommandRow[] = [];
      for (const item of group.rows) {
        if (typeof item !== "string") {
          if (item !== SEP) {
            console.warn("CommandSheet: an entry that names no command was left out", item);
          }
          continue;
        }
        const read = this._read(item);
        if (read) {
          const row = CommandRow.make(this, read, false, !group.name) as unknown as CommandRow;
          list.appendChild(row);
          row.checkInit();
          rows.push(row);
        }
      }
      return { name: group.name, section, title, list, rows };
    });
    this.list.appendChild(this.spacer);
    this._buildChips();
    this.pinnedKey = "";
    this._syncPinned();
    this._applySearch();
  }

  private _buildChips() {
    this.chips.replaceChildren(
      ...this.built.map((group, i) => {
        const chip = el("button");
        chip.type = "button";
        chip.textContent = group.name;
        chip.setAttribute("data-command-chip", group.name);
        chip.addEventListener("click", () => this.jumpTo(i));
        return chip;
      })
    );
    this.activeChip = -1;
  }

  /** Scrolls the list to the group numbered `index`. */
  jumpTo(index: number) {
    const group = this.built[index];
    if (group) {
      this.list.scrollTop += this._topOf(group);
      this._markChip();
    }
  }

  // how far the group's top is below the list's
  private _topOf(group: BuiltGroup) {
    return group.section.getBoundingClientRect().top - this.list.getBoundingClientRect().top;
  }

  // the chip of the last group whose title has reached the top of the list
  private _markChip() {
    let active = 0;
    this.built.forEach((group, i) => {
      if (this._topOf(group) <= 1) {
        active = i;
      }
    });
    if (active !== this.activeChip) {
      this.activeChip = active;
      this._styleChips();
    }
  }

  /** Shows only the commands whose name, note or description holds every word of `text`. */
  search(text: string) {
    this.query = text.trim().toLowerCase();
    this.list.scrollTop = 0;
    this._applySearch();
  }

  private _applySearch() {
    const words = this.query.split(/\s+/).filter((word) => word !== "");
    let found = 0;
    for (const group of this.built) {
      let shown = 0;
      for (const row of group.rows) {
        const text = words.length > 0 ? row.searchText : "";
        const hit = words.every((word) => text.includes(word));
        row.style.display = hit ? "block" : "none";
        // the first row shown has no line over it
        row.style.borderTop =
          hit && shown > 0 ? `1px solid ${this.getDefault("RowLine") as string}` : "none";
        shown += hit ? 1 : 0;
      }
      group.section.style.display = shown > 0 ? "block" : "none";
      found += shown;
    }
    const searching = words.length > 0;
    this.chips.style.display = this.searchable && !searching ? "flex" : "none";
    this.pinned.style.display = !searching && this.pinnedRows.childNodes.length > 0 ? "" : "none";
    this.spacer.style.display = this.searchable && !searching ? "block" : "none";
    this.empty.style.display = found === 0 ? "block" : "none";
    this.empty.textContent = searching ? `No command matches "${this.query}".` : "No commands.";
  }

  private _syncPinned() {
    const paths = this.searchable ? (this.pins?.list() ?? []) : [];
    const key = paths.join("\n");
    if (key === this.pinnedKey) {
      return;
    }
    this.pinnedKey = key;
    this.pinnedRows.replaceChildren();
    const rows = this.built.flatMap((group) => group.rows);
    for (const path of paths) {
      // a pin whose command is no longer in the list is left out
      const row = rows.find((r) => r.row!.toolpath === path)?.row;
      if (row) {
        const pill = CommandRow.make(this, row, true);
        this.pinnedRows.appendChild(pill);
        pill.checkInit();
      }
    }
    this._applySearch();
  }

  /** Runs a command, unless a listener cancels `commandrun`. */
  run(toolpath: string) {
    // read first, as a listener may take the sheet out of the document
    const ctx = this.ctx;
    const event = new CustomEvent("commandrun", { detail: { toolpath }, cancelable: true });
    if (!this.dispatchEvent(event)) {
      return;
    }
    if (activityOn) {
      setToolRoute("menu", toolpath, toolpath);
    }
    try {
      ctx.api.execTool(ctx, toolpath).catch((error: unknown) => {
        if (!reportIfRefused(error, ctx)) {
          util.print_stack(error as Error);
        }
      });
    } finally {
      if (activityOn) {
        clearToolRoute();
      }
    }
  }

  update() {
    super.update();
    this._syncPinned();
    this._fitSpacer();
  }

  // room under the last group, so that its chip can bring it to the top like any other
  private _fitSpacer() {
    const last = this.built[this.built.length - 1];
    if (!last || !this.searchable) {
      return;
    }
    const room = this.list.clientHeight - last.section.getBoundingClientRect().height;
    const height = Math.max(Math.floor(room), 0) + "px";
    if (this.spacer.style.height !== height) {
      this.spacer.style.height = height;
      this._markChip();
    }
  }

  private _styleChips() {
    Array.from(this.chips.children).forEach((chip, i) => {
      const on = i === this.activeChip;
      const font = on ? "ChipOnText" : "ChipText";
      const height = themeNum(this, "ChipHeight", 44);
      css(chip as HTMLElement, {
        flex        : "0 0 auto",
        boxSizing   : "border-box",
        height      : height + "px",
        padding     : "0 11px",
        border      : `1px solid ${this.getDefault("PillBorder") as string}`,
        borderRadius: height / 2 + "px",
        background  : String(this.getDefault(on ? "ChipOnBG" : "ChipBG")),
        font        : fontCSS(this, font),
        color       : (this.getDefault(font) as CSSFont | undefined)?.color ?? "",
      });
      chip.setAttribute("aria-pressed", String(on));
    });
  }

  setCSS() {
    super.setCSS();
    const gap = themeNum(this, "SectionGap", 12) + "px";
    const inset = themeNum(this, "SectionInset", 4) + "px";
    const radius = themeNum(this, "ListRadius", 3) + "px";
    const border = `1px solid ${this.getDefault("ListBorder") as string}`;
    css(this, { display: "flex", flexDirection: "column", minHeight: "0", gap: "8px" });
    css(this.searchBox, {
      display   : this.searchable ? "flex" : "none",
      alignItems: "center",
      gap       : "8px",
      flex      : "0 0 auto",
      boxSizing : "border-box",
      height    : themeNum(this, "FieldHeight", 44) + "px",
      padding   : "0 12px",
      background: String(this.getDefault("FieldBG")),
      border,
      borderRadius: radius,
      stroke      : String(this.getDefault("FieldGlyph")),
      fill        : "none",
    });
    const field = this.field;
    if (field) {
      field.style.flex = "1 1 auto";
      css(field.dom, {
        width  : "100%",
        height : themeNum(this, "FieldHeight", 44) - 2 + "px",
        outline: "none",
        font   : fontCSS(this, "ChipText"),
      });
    }
    css(this.chips, { flex: "0 0 auto", gap: "6px", overflowX: "auto", scrollbarWidth: "none" });
    css(this.list, {
      flex              : "1 1 auto",
      minHeight         : "0",
      overflowY         : "auto",
      overscrollBehavior: "contain",
    });
    const title = {
      font   : fontCSS(this, "TitleText"),
      color  : (this.getDefault("TitleText") as CSSFont | undefined)?.color ?? "",
      padding: `${gap} ${inset} 6px ${inset}`,
    };
    css(this.pinnedTitle, title);
    css(this.pinnedRows, { display: "flex", flexWrap: "wrap", gap: "8px" });
    css(this.empty, { ...title, font: fontCSS(this, "NoteText") });
    for (const group of this.built) {
      css(group.title, { ...title, display: group.name ? "block" : "none" });
      css(group.list, {
        background: String(this.getDefault("ListBG")),
        border,
        borderRadius: radius,
        overflow    : "hidden",
      });
    }
    this._styleChips();
    this._applySearch();
  }
}
UIBase.internalRegister(CommandSheet);
