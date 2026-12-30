import { loadUIData, saveUIData, UIBase } from "../../core/ui_base";
import * as util from "../../path-controller/util/util";
import { Vector2 } from "../../path-controller/util/vectormath";
import type { StructReader } from "../../util/nstructjs";
import type { Screen } from "../FrameManager";
import type { AreaAny, ScreenArea } from "../ScreenArea";

type AnyScreen = Screen<any, any>;

/** Calls `_ondestroy` on every widget, then takes them all out of the DOM. */
export function destroyWidgets(screen: AnyScreen) {
  screen.unlisten();

  //unlike other ondestroy functions, this one physically dismantles the DOM tree
  const recurse = (n: any, second_pass: number, parent?: any) => {
    if (n.__pass === second_pass) {
      console.warn("CYCLE IN DOM TREE!", n, parent);
      return;
    }

    n.__pass = second_pass;

    n._forEachChildWidget((n2: any) => {
      if (n === n2) return;
      recurse(n2, second_pass, n);

      try {
        if (!second_pass && !n2.__destroyed) {
          n2.__destroyed = true;
          n2._ondestroy();
        }
      } catch (error) {
        print_stack(error);
        console.log("failed to exectue an ondestroy callback");
      }

      n2.__destroyed = true;

      try {
        if (second_pass) {
          n2.remove();
        }
      } catch (error) {
        print_stack(error);
        console.log("failed to remove element after ondestroy callback");
      }
    });
  };

  const id = ~~(Math.random() * 1024 * 1024);

  recurse(screen, id, undefined);
  recurse(screen, id + 1, undefined);
}

/** Removes and destroys every widget below `widget`, starting with the innermost ones. */
function destroyChildWidgets(widget: UIBase) {
  const children: UIBase[] = [];
  widget._forEachChildWidget((child) => {
    children.push(child);
  });

  for (const child of children) {
    destroyChildWidgets(child);
    child.remove();
  }
}

/** Destroys an editor that is out of the DOM, where `destroyWidgets` does not reach it. */
export function destroyDetachedEditor(editor: AreaAny) {
  destroyChildWidgets(editor);
  editor._ondestroy();
}

export function clear(screen: AnyScreen) {
  screen._ondestroy();

  screen.sareas = [];
  screen.sareas.active = undefined;

  for (const child of Array.from(screen.childNodes)) {
    child.remove();
  }
  for (const child of Array.from(screen.shadow.childNodes)) {
    // the merged rules live in the tag's sheet, which taking the tag out would drop
    if (child !== screen.globalCSS) {
      child.remove();
    }
  }
}

export function copy<S extends AnyScreen>(screen: S): S {
  const ret = UIBase.createElement(
    (screen.constructor as unknown as typeof Screen).define().tagname
  ) as S;
  ret.ctx = screen.ctx;
  ret.checkInit();

  for (const sarea of screen.sareas) {
    const sarea2 = sarea.copy(ret);

    sarea2._ctx = screen.ctx;
    sarea2.screen = ret;
    sarea2.parentWidget = ret;

    ret.appendChild(sarea2);
  }

  for (const sarea of ret.sareas) {
    sarea.ctx = screen.ctx;
    if (sarea.area!.ctx === undefined) {
      sarea.area!.ctx = screen.ctx;
    }

    sarea.area!.push_ctx_active();
    sarea.checkInit();
    sarea.area!.checkInit();
    sarea.area!.pop_ctx_active();

    for (const area of sarea.editors) {
      if (area.ctx === undefined) {
        area.ctx = screen.ctx;
      }

      area.push_ctx_active();
      area.checkInit();
      area.pop_ctx_active();
    }
  }

  ret.update();
  ret.regenBorders();
  ret.setCSS();

  return ret;
}

/** Builds the tiles that `Screen.toJSON` saved, once the screen has loaded the rest of `obj`. */
export function loadTilesJSON(
  screen: AnyScreen,
  obj: Record<string, any>,
  schedule_resize: boolean
) {
  for (const sarea of obj.sareas) {
    const sarea2 = UIBase.createElement("screenarea-x") as ScreenArea;

    sarea2.ctx = screen.ctx;
    sarea2.screen = screen;

    screen.appendChild(sarea2);

    sarea2.loadJSON(sarea);
  }

  screen.regenBorders();
  screen.setCSS();

  if (schedule_resize) {
    window.setTimeout(() => {
      screen.on_resize(screen.size, [window.innerWidth, window.innerHeight]);
    }, 50);
  }
}

export function loadSTRUCT<S extends AnyScreen>(screen: S, reader: StructReader<S>): S {
  screen.clear();

  reader(screen);

  //handle old files that might have saved as simple arrays
  screen.size = new Vector2(screen.size);

  const sareas = screen.sareas;
  screen.sareas = [];

  for (const sarea of sareas) {
    sarea.screen = screen;
    sarea.parentWidget = screen;

    screen.appendChild(sarea);
  }

  screen.regenBorders();
  screen.setCSS();

  screen.doOnce(() => {
    screen.loadUIData(screen.uidata);
    screen.uidata = undefined;
  });

  return screen;
}

export function saveScreenUIData(screen: AnyScreen) {
  try {
    return saveUIData(screen, "screen");
  } catch (error) {
    util.print_stack(error as Error);
    console.log("Failed to save UI state data");
  }
}

export function loadScreenUIData(screen: AnyScreen, str: string | undefined) {
  try {
    loadUIData(screen, str);
  } catch (error) {
    util.print_stack(error as Error);
    console.log("Failed to load UI state data");
  }
}
