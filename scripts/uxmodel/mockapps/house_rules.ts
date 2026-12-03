import { type Rule } from "../model";

/** The rules every mock application is held to, whatever protocols it claims. */
export const houseRules: Rule[] = [
  {
    kind: "unique-keys",
    id  : "house.unique-keys",
    why : "A key that names two controls in one scope cannot be pointed at.",
  },
  {
    kind: "no-dead-bindings",
    id  : "house.no-dead-bindings",
    why : "A binding that an earlier keymap always takes is a shortcut the user cannot use.",
  },
  {
    kind    : "route",
    id      : "house.every-command-is-visible",
    why     : "A command reachable only by a hotkey cannot be discovered by looking.",
    commands: { all: true },
    anyOf   : ["menu", "button"],
  },
  {
    kind    : "consistent-chords",
    id      : "house.select-all-key",
    why     : "Select All must be the same key in every editor that has a selection.",
    protocol: "Selection",
    action  : "selectAll",
  },
  {
    kind    : "consistent-chords",
    id      : "house.select-none-key",
    why     : "Clearing the selection must be the same key in every editor that has a selection.",
    protocol: "Selection",
    action  : "selectNone",
  },
  {
    kind: "valid-state",
    id  : "house.valid-state",
    why: "A value that does not fit its declared type makes every check that reads it meaningless.",
  },
];
