import { simple, type Container } from "path.ux";

import { COMMAND_GROUPS } from "../core/commands";

/** Registers the main menu with the simple framework, one menu per group of core/commands.ts. */
export function registerMainMenu() {
  simple.Editor.registerAppMenu((_ctx, container) => {
    const con = container as Container;

    for (const group of COMMAND_GROUPS) {
      con.menu(group.name, [...group.rows]);
    }
  });
}
