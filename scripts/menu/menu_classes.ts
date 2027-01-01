import { LateClass } from "../core/base/late_class";
import type { DropBox } from "./dropbox";
import type { Menu } from "./menu";

// The menu classes, for the wrangler, which both of their modules import

export const menuClass = new LateClass<Menu>();
export const dropBoxClass = new LateClass<DropBox>();
