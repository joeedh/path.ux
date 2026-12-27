import { simple, type Container } from "path.ux";

/** Registers the menu bar's File and Edit menus with the simple framework. */
export function registerMenu() {
  simple.Editor.registerAppMenu((_ctx, container) => {
    const con = container as Container;

    con.menu("File", ["app.new()", "app.open()", "app.save()", "app.save_as()"]);
    con.menu("Edit", ["app.undo()", "app.redo()"]);
  });
}
