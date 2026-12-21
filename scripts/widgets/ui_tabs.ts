// The tab widgets. The classes live in ./tabs/, and this module is their public face, so
// what it re-exports is exactly what reaches the pathux barrel
export { TabItemContainer } from "./tabs/item_container";
export { TabItem } from "./tabs/item";
export { ModalTabMove } from "./tabs/move";
export { TabBar } from "./tabs/bar";
export { TabContainer, tab_idgen } from "./tabs/container";
export { clampTabScroll, layoutTabRows, type TabRowInput, type TabRowLayout } from "./tabs/rows";
