import { type Rule } from "../model";
import { always } from "../predicate";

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
    kind: "no-borrowed-keys",
    id  : "house.no-borrowed-keys",
    why: "A key that acts on an editor the user is not in changes something they are not looking at.",
  },
  {
    kind: "surfaces-declared",
    id  : "house.surfaces-declared",
    why : "A pointer handler the model cannot read is behaviour no rule can hold to account.",
  },
  {
    kind  : "press-covered",
    id    : "house.press-covered",
    why   : "A press that nothing declares is either a gap or a handler nobody wrote down.",
    within: always,
  },
  {
    kind: "machines-sound",
    id  : "house.machines-sound",
    why : "A gesture the user cannot finish or cancel leaves the pointer stuck.",
  },
  {
    kind: "min-target",
    id  : "house.min-target",
    why : "A control smaller than the pointer can reliably hit gets missed.",
    min : 20,
  },
  {
    kind: "valid-state",
    id  : "house.valid-state",
    why: "A value that does not fit its declared type makes every check that reads it meaningless.",
  },
  {
    kind: "controls-follow-commands",
    id  : "house.controls-follow-commands",
    why : "A control drawn enabled while its command refuses invites a press that does nothing.",
  },
];
