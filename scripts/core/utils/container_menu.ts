import { PackFlags, iconSheetFromPackFlag } from "../ui_base";
import type { IContextBase } from "../context_base";
import { Menu } from "../../menu/menu";
import { createMenu } from "../../menu/menu_ops";
import type { DropBox } from "../../menu/dropbox";
// registers dropbox-x, which the type import alone does not
import "../../menu/dropbox";
import type { MenuTemplate } from "../../menu/menu_types";
import { InheritFlag, ToolOp } from "../../path-controller/toolsys/toolop";
import { reportIfRefused } from "../../path-controller/toolsys/refusal";
import { activityOn, clearToolRoute, setToolRoute } from "../../path-controller/toolsys/activity";
import * as util from "../../path-controller/util/util";
import { ToolOpAny } from "../../path-controller/controller/controller_abstract";
import type { Button, IconButton } from "../../widgets/ui_widgets";
import { UIBase } from "../ui_base";
import { PathToolMeta, StdUXMeta } from "../base/ui_meta_tags";
import { parsePathOverrides } from "../../path-controller/controller/path_overrides";
import type { Container } from "../ui";
import { followCanRun, hasOwnCanRun, toolsFollowCanRun } from "./tool_can_run";

/**example usage:

 .menu([
 "some_tool_path.tool()|CustomLabel",
 ui_widgets.Menu.SEP,
 "some_tool_path.another_tool()",
 "some_tool_path.another_tool()|CustomLabel::Custom Hotkey String",
 ["Name", () => {console.log("do something")}]
 ])

 **/
export function menuImpl<CTX extends IContextBase, SELF extends string>(
  self: Container<CTX, SELF, string>,
  title: string,
  list: MenuTemplate,
  packflag = 0,
  autoSearchMode = false
) {
  const dbox = UIBase.createElement("dropbox-x") as DropBox<CTX>;

  dbox._name = title;
  dbox.setAttribute("simple", "true");
  dbox.setAttribute("name", title);
  dbox.setAttribute("autoSearchMode", autoSearchMode ? "true" : "false");

  if (list instanceof Menu) {
    dbox._build_menu = async function (this: DropBox<CTX>) {
      if (this._menu?.parentNode !== undefined) {
        this._menu.remove();
      }

      this._menu = createMenu(this.ctx, title, list);
      return;
    };
  } else if (list) {
    dbox.template = list;
  }

  self._container_inherit(dbox, packflag);
  self._add(dbox);
  dbox.checkInit();
  return dbox;
}

export function toolPanelImpl<CTX extends IContextBase, SELF extends string>(
  self: Container<CTX, SELF, string>,
  path_or_cls: string | typeof ToolOp,
  args: {
    label?: string;
    packflag?: number;
    createCb?: (cls: typeof ToolOp) => ToolOpAny;
    /** @deprecated */
    create_cb?: (cls: typeof ToolOp) => ToolOpAny;
    container?: Container<CTX>;
    defaultsPath?: string;
  } = {}
) {
  let cls: any;

  if (typeof path_or_cls === "string") {
    cls = self.ctx.api.parseToolPath(path_or_cls);
  } else {
    cls = path_or_cls;
  }

  const tdef = cls._getFinalToolDef();
  const packflag = (args.packflag as number) ?? 0;
  const label = args.label ?? tdef.uiname ?? tdef.toolpath!;
  const createCb = (args.createCb ?? args.create_cb) as Function | undefined;
  const container = (args.container ?? self.panel(label)) as Container<CTX>;
  let defaultsPath = (args.defaultsPath as string) ?? "toolDefaults";

  if (defaultsPath.length > 0 && !defaultsPath.endsWith(".")) {
    defaultsPath += ".";
  }

  const path = defaultsPath + tdef.toolpath;

  container.useIcons(false);

  const inputs = (tdef.inputs instanceof InheritFlag ? tdef.inputs.slots : tdef.inputs) ?? {};
  for (const k in inputs) {
    const prop = inputs[k];

    if (prop.access.private) {
      continue;
    }

    const apiname = prop.apiname ?? k;
    const path2 = path + "." + apiname;

    container.prop(path2);
  }

  container.tool(path_or_cls, packflag, createCb, label);
  return container;
}

/** The options of `Container.tool` given as an object. */
export interface ToolButtonArgs {
  packflag?: number;
  createCb?: (cls: typeof ToolOp) => ToolOpAny;
  label?: string;
  /**
   * Whether the button greys out while its command's `canRun` refuses. Defaults to
   * `Container.toolButtonsFollowCanRun`, and to false when the call passes its own `createCb`,
   * which was written to run at a click rather than at every check.
   */
  followCanRun?: boolean;
  /** The icon a `PackFlags.USE_ICONS` button draws, in place of the tool's own or where it has none. */
  icon?: number;
}

export function toolImpl<CTX extends IContextBase, SELF extends string>(
  self: Container<CTX, SELF, string>,
  path_or_cls: string | typeof ToolOp,
  packflag_or_args: number | ToolButtonArgs = 0,
  createCb?: Function,
  label?: string
) {
  let cls: typeof ToolOp | undefined;
  let packflag: number;
  let follow: boolean | undefined;
  let icon: number | undefined;

  if (typeof packflag_or_args === "object") {
    const args = packflag_or_args;

    packflag = args.packflag ?? 0;
    createCb = args.createCb;
    label = args.label;
    follow = args.followCanRun;
    icon = args.icon;
  } else {
    packflag = packflag_or_args ?? 0;
  }

  if (typeof path_or_cls == "string") {
    if (path_or_cls.search(/\|/) >= 0) {
      const parts = path_or_cls.split("|");

      if (label === undefined && parts.length > 1) {
        label = parts[1].trim();
      }

      path_or_cls = parts[0].trim();
    }

    if (self.ctx === undefined) {
      console.warn("self.ctx was undefined in tool()");
      return;
    }

    cls = self.ctx.api.parseToolPath(path_or_cls);

    if (cls === undefined) {
      console.warn('Unknown tool for toolpath "' + path_or_cls + '"');
      return;
    }
  } else {
    cls = path_or_cls;
  }

  packflag |= self.inherit_packflag & ~PackFlags.NO_UPDATE;
  const ownCreate = createCb;
  // a tool with no canRun of its own never refuses, so there is nothing to follow
  follow = hasOwnCanRun(cls) && (follow ?? (ownCreate === undefined && toolsFollowCanRun()));

  if (createCb === undefined) {
    const toolpath =
      typeof path_or_cls === "string" ? path_or_cls : path_or_cls.tooldef().toolpath!;
    createCb = (cls: typeof ToolOp) => {
      return self.ctx.api.createTool(self.ctx, toolpath);
    };
  }

  // a disabled button drops the click itself, a button that follows canRun included
  const cb = () => {
    const ctx = self.ctx;
    const toolob = createCb!(cls);

    // a click reaches here past a control that may not have greyed in time
    const report = (error: unknown) => {
      if (!reportIfRefused(error, ctx)) {
        util.print_stack(error as Error);
      }
    };
    if (!activityOn || typeof path_or_cls !== "string") {
      ctx.api.execTool(ctx, toolob).catch(report);
      return;
    }
    const written = parsePathOverrides(path_or_cls).path;
    setToolRoute("button", written, written);
    try {
      ctx.api.execTool(ctx, toolob).catch(report);
    } finally {
      clearToolRoute();
    }
  };

  const def =
    typeof path_or_cls === "string" ? self.ctx.api.getToolDef(path_or_cls) : cls.tooldef();
  let tooltip = def.description ?? def.uiname ?? "";

  //is there a hotkey hardcoded in the class?
  if (def.hotkey !== undefined) {
    tooltip += "\n\t" + def.hotkey;
  } else {
    //if not, use getToolPathHotkey api
    let path = path_or_cls;

    if (typeof path != "string") {
      path = def.toolpath!;
    }

    const hotkey = self.ctx.api.getToolPathHotkey(self.ctx, path);
    if (hotkey) {
      tooltip += "\n\tHotkey: " + hotkey;
    }
  }

  let ret: IconButton<CTX> | Button<CTX>;

  icon ??= def.icon;
  if (icon !== undefined && packflag & PackFlags.USE_ICONS) {
    label = label === undefined ? tooltip : label;

    const check = self.iconbutton(icon, label, cb);

    check.iconsheet = iconSheetFromPackFlag(packflag);
    check.packflag |= packflag;
    check.description = tooltip;
    ret = check;
  } else {
    label = label === undefined ? (def.uiname ?? def.toolpath!) : label;

    ret = self.button(label, cb);
    ret.description = tooltip;
    ret.packflag |= packflag;
  }

  // ensureMeta rather than setMeta: an app that also tags this button through its own layer
  // would otherwise get a console warning per control and a clobbered tag
  const toolpath = def.toolpath ?? (typeof path_or_cls === "string" ? path_or_cls : "");
  const fullPath =
    typeof path_or_cls === "string" ? parsePathOverrides(path_or_cls).path : toolpath;
  ret
    .ensureMeta(StdUXMeta)
    .tools.push(new PathToolMeta(toolpath, undefined, { fullPath, classPath: def.toolpath }));

  if (follow) {
    const asked = cls;
    // built anew at each check, from the inputs as they are now: a tool panel's fields edit them
    followCanRun(ret, asked, (ctx) =>
      ownCreate !== undefined
        ? (ownCreate(asked) as ToolOpAny)
        : (ctx.api.createTool(ctx, fullPath) as ToolOpAny)
    );
  }

  return ret;
}
