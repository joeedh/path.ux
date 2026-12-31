import { PackFlags, UIBase } from "../core/ui_base";
import { ColumnFrame } from "../core/ui_containers";
import { ListProperty, Numeric, StringSetProperty } from "../path-controller/toolsys/toolprop";
import { UndoFlags, ToolFlags, ToolOp } from "../path-controller/toolsys/toolop";
import { ToolMacro } from "../path-controller/toolsys/toolmacro";

import { ToolPropertyBase } from "../path-controller/toolsys/toolprop";
import { IContextBase } from "../core/context_base";

const LastKey = Symbol("LastToolPanelId");
let tool_idgen = 0;

export function getLastToolStruct(ctx: IContextBase) {
  let ret = (ctx.state as any)._last_tool;

  if (!ret) {
    ret = ctx.toolstack.headOp;
  } else {
    let msg = "Passing the last tool to last-tool-panel via appstate._last_tool is deprecated;";
    msg += "\nctx.toolstack.head is now used instead.";

    console.warn(msg);
  }

  return ret;
}

interface ToolEventEntry {
  panel: LastToolPanel;
  cb: (() => void) | null;
  prop: ToolPropertyBase;
}

const last_tool_eventmap: ToolEventEntry[] = [];

/* Try to avoid memory leaks when last tool panels are hidden. */
const unlinkTimer = window.setInterval(() => {
  // a test runner can remove the window while this timer runs; a page always has one
  if (typeof window === "undefined") {
    clearInterval(unlinkTimer);
    return;
  }

  for (const entry of last_tool_eventmap) {
    const panel = entry.panel;
    if (!panel.isConnected || panel.hidden) {
      if (window.DEBUG && (window.DEBUG as any).lastToolPanel) {
        console.log("Disconnecting last tool panel from toolstack.");
      }

      panel.unlinkEvents();
      panel.needsRebuild = true;
      break;
    }
  }
}, 500);

/*
 *
 * This panel shows the most recently executed ToolOp's
 * settings.  It assumes that recent toolops are accessible
 * in ctx.last_tool.
 * */
export class LastToolPanel<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "LastToolPanel"
> {
  ignoreOnChange: boolean;
  on_change: (() => void) | null;
  _tool_id: number | undefined;
  needsRebuild: boolean;
  last_tool: ToolOp | undefined;
  /** Whether the panel was built for a macro that ended before all its members ran. */
  private _partial = false;

  constructor() {
    super();

    this.ignoreOnChange = false;
    this.on_change = null;
    this._tool_id = undefined;
    this.useDataPathUndo = false;
    this.needsRebuild = false;
  }

  init() {
    super.init();

    this.useDataPathUndo = false;
    this.rebuild();
  }

  /** client code can subclass and override this method */
  getToolStackHead(ctx: CTX) {
    //don't process the root toolop
    let bad: boolean = ctx.toolstack.length === 0 || ctx.toolstack.cur >= ctx.toolstack.length;
    bad = bad || ctx.toolstack.cur < 0;
    bad = bad || !!(ctx.toolstack[ctx.toolstack.cur].undoflag & UndoFlags.IS_UNDO_ROOT);

    if (bad) {
      return undefined;
    }

    return ctx.toolstack[ctx.toolstack.cur];
  }

  /** Whether `tool` is a macro whose gesture ended before all its members ran. */
  private _isPartial(tool: ToolOp | undefined): boolean {
    return tool instanceof ToolMacro && tool.endedEarly && !this.ctx.toolstack.gestureOf(tool);
  }

  rebuild() {
    const ctx = this.ctx;
    if (ctx === undefined) {
      this._tool_id = -1; //wait for .ctx
      return;
    }

    this.needsRebuild = false;

    this.clear();

    this.label("Recent Command Settings");

    const tool = this.getToolStackHead(ctx);
    this._partial = this._isPartial(tool);

    if (!tool) {
      this.setCSS();
      return;
    }

    const def = (tool.constructor as any).tooldef();

    const panel = this.panel(def.uiname);

    this.on_change = async () => {
      if (this.ignoreOnChange) {
        return;
      }

      if (ctx.toolstack.gestureOf(tool)) {
        return;
      }

      // A change fired while an operation holds the toolstack is the op writing
      // its own inputs (exec, undo, redo), not a user edit, and must not rerun it
      if (ctx.toolstack.locked) {
        return;
      }

      const head = await ctx.toolstack.head;
      if (tool === head) {
        // The guard has to outlive the rerun: it is async now, and the rerun's
        // own input updates would otherwise fire this handler again in a loop
        this.ignoreOnChange = true;
        try {
          await ctx.toolstack.rerun(tool);
        } finally {
          this.ignoreOnChange = false;
        }
      } else {
        this.unlinkEvents();
      }
    };

    this.buildTool(ctx, tool, panel);
    this.flushUpdate();
    this.flushUpdate();
  }

  unlinkEvents() {
    for (const entry of Array.from(last_tool_eventmap)) {
      if (entry.panel === (this as any) || !entry.panel.isConnected) {
        entry.prop.off("change", entry.cb!);
        (last_tool_eventmap as any).remove(entry);

        if (entry.panel !== (this as any)) {
          entry.panel.needsRebuild = true;
        }
      }
    }
  }

  /** client code can subclass and override this method */
  buildTool(ctx: CTX, tool: ToolOp, panel: any) {
    if (tool.flag & ToolFlags.PRIVATE) {
      return;
    }

    this.unlinkEvents();
    this.last_tool = tool;

    panel.useDataPathUndo = false;
    for (const k in tool.inputs) {
      const prop = (tool.inputs as any)[k] as ToolPropertyBase;

      // do not do list properties
      if (prop instanceof ListProperty || prop instanceof StringSetProperty) {
        continue;
      }

      if (prop.access.private || prop.access.readOnly) {
        continue;
      }

      // a rerun does not reach a macro's members that did not run
      if (this._partial && (tool as ToolMacro<CTX>).isUnusedInput(prop)) {
        continue;
      }

      prop.on("change", this.on_change!);
      last_tool_eventmap.push({
        panel: this as any,
        cb   : this.on_change,
        prop,
      });

      const path = `last_tool.${k}`;
      const uiname = prop.uiname ?? ToolPropertyBase.makeUIName(k);

      panel.label(uiname);
      let packflag = 0;

      /* Default to roller number sliders. */
      if (!(prop.has(Numeric) && prop.numeric.ui.sliderStyle === "simple")) {
        packflag |= PackFlags.FORCE_ROLLER_SLIDER;
      }

      let ret: UIBase | undefined;
      try {
        ret = panel.prop(path, packflag);
      } catch (e) {
        console.warn((e as any)!.stack);
        console.warn((e as any)!.message);
      }

      if (ret) {
        //ret.onchange = function() {
        //ctx.toolstack.rerun(tool);
        //}
      }
    }
    this.setCSS();
  }

  update() {
    super.update();
    const ctx = this.ctx;

    if (!ctx) {
      return;
    }

    const tool = this.getToolStackHead(ctx) as any;

    this.needsRebuild =
      this.needsRebuild ||
      (tool &&
        (!(LastKey in tool) ||
          tool[LastKey] !== this._tool_id ||
          this._isPartial(tool) !== this._partial));

    if (this.needsRebuild) {
      if (!(LastKey in tool)) {
        tool[LastKey] = tool_idgen++;
      }
      this._tool_id = tool[LastKey];

      this.rebuild();
    }
  }

  static define() {
    return {
      tagname: "last-tool-panel-x",
    };
  }
}

UIBase.internalRegister(LastToolPanel);
