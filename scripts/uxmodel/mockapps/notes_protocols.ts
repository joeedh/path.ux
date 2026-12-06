import { judgeBindings } from "../keys";
import { implId, type ProtocolDef, type Rule } from "../model";
import { eq } from "../predicate";
import { bool } from "../types";

// These protocols belong to the notes app and are written with the same API as the library's

/**
 * A clipboard. An editor that claims it binds whether the clipboard holds anything, and
 * commands for copying and pasting. Paste must never be offered while the clipboard is empty.
 */
export const Clipboard: ProtocolDef = {
  name   : "Clipboard",
  slots  : { holds: { type: () => bool, required: true } },
  actions: {
    copy: {
      anyOf   : ["hotkey", "menu"],
      required: true,
      why     : "Copying is done too often to sit behind a pointer alone.",
    },
    paste: {
      anyOf   : ["hotkey", "menu"],
      required: true,
      why     : "Pasting is done too often to sit behind a pointer alone.",
    },
  },
  rules(impl): Rule[] {
    const paste = impl.actions.paste;
    const holds = impl.state.holds;
    if (paste === undefined || holds === undefined) {
      return [];
    }
    return [
      {
        kind   : "enabled",
        id     : `Clipboard.no-paste-from-nothing@${implId(impl)}`,
        why    : "A paste that does nothing reads as a paste that failed.",
        command: paste,
        when   : eq(holds, false),
        expect : false,
      },
    ];
  },
};

/**
 * A state the editor stays in until the user leaves it, such as editing text. An editor that
 * claims it binds whether the state is on, and the command that leaves it. Leaving must work
 * whenever the state is on, and Escape must be a key for it.
 */
export const Modal: ProtocolDef = {
  name   : "Modal",
  slots  : { on: { type: () => bool, required: true } },
  actions: {
    leave: {
      anyOf   : ["hotkey"],
      required: true,
      why     : "A state the keyboard cannot leave traps anyone who is not using a pointer.",
    },
  },
  rules(impl): Rule[] {
    const leave = impl.actions.leave;
    const on = impl.state.on;
    if (leave === undefined || on === undefined) {
      return [];
    }
    return [
      {
        kind   : "enabled",
        id     : `Modal.can-always-leave@${implId(impl)}`,
        why    : "A state the user cannot leave is a dead end.",
        command: leave,
        when   : eq(on, true),
        expect : true,
      },
      {
        kind : "custom",
        id   : `Modal.escape-leaves@${implId(impl)}`,
        why  : "Escape is the key people try first when they want out.",
        text : `require Escape to run ${leave} in ${impl.scope}`,
        reads: {},
        check: (model) => {
          const escape = judgeBindings(model, impl.scope, []).filter(
            (entry) => entry.candidate.chord === "Escape" && entry.verdict !== "dead"
          );
          const ok = escape.some((entry) => entry.candidate.command === leave);
          const runs = escape.map((entry) => entry.candidate.command).join(", ") || "nothing";
          return [
            {
              ok,
              subject: leave,
              message: ok ? "Escape leaves the state" : `Escape runs ${runs}`,
            },
          ];
        },
      },
    ];
  },
};

/** A list that can be narrowed by typing. The claiming editor must hold a search field. */
export const Searchable: ProtocolDef = {
  name   : "Searchable",
  slots  : {},
  actions: {},
  rules(impl): Rule[] {
    return [
      {
        kind : "custom",
        id   : `Searchable.has-a-field@${implId(impl)}`,
        why  : "A list that claims to be searchable needs somewhere to type the search.",
        text : `require a node with the role search-field in ${impl.scope}`,
        reads: {},
        check: (model) => {
          const fields = [...model.nodes.values()].filter(
            (node) => node.scope === impl.scope && node.roles.includes("search-field")
          );
          return [
            {
              ok     : fields.length > 0,
              subject: impl.scope,
              message: fields.length > 0 ? "has a search field" : "has no search field",
            },
          ];
        },
      },
    ];
  },
};
