import { type RuleSet } from "./check";
import { TOUCH } from "./library";
import { type Rule } from "./model";

/**
 * What became of one rule when a rule set was moved to touch input. `kept` and `dropped` need
 * no thought. `changed` follows a fixed recipe. `judgement` is a rule a person has to rework,
 * and `added` is a rule the desktop set had no need for.
 */
export interface TransformEntry {
  readonly rule: string;
  readonly action: "kept" | "changed" | "dropped" | "judgement" | "added";
  readonly note: string;
}

export interface TouchOptions {
  /** The smallest side a pressable control may have, in CSS pixels. */
  readonly minTarget: number;
  /** How many tool buttons fit in one editor. */
  readonly maxToolButtons: number;
}

function one(rule: Rule, options: TouchOptions): { rules: Rule[]; entry: TransformEntry } {
  const entry = (action: TransformEntry["action"], note: string): TransformEntry => ({
    rule: rule.id,
    action,
    note,
  });

  switch (rule.kind) {
    case "route": {
      const usable = rule.anyOf.filter((via) => via !== "hotkey");
      if (usable.length === rule.anyOf.length) {
        return { rules: [rule], entry: entry("kept", "names no hotkey") };
      }
      if (usable.length > 0) {
        return {
          rules: [{ ...rule, anyOf: usable }],
          entry: entry("changed", `a hotkey no longer counts; still needs ${usable.join(" or ")}`),
        };
      }
      return {
        rules: [{ ...rule, anyOf: ["button", "menu", "gesture"] }],
        entry: entry(
          "judgement",
          "asked for a hotkey and nothing else; any pointer route now counts"
        ),
      };
    }

    case "consistent-chords":
      return {
        rules: [
          {
            kind    : "consistent-via",
            id      : rule.id,
            why     : `${rule.why} Without keys, the same holds for where the control is found.`,
            protocol: rule.protocol,
            action  : rule.action,
          },
        ],
        entry: entry(
          "changed",
          "one key in every editor becomes one kind of route in every editor"
        ),
      };

    case "no-dead-bindings":
    case "no-borrowed-keys":
      return { rules: [], entry: entry("dropped", "speaks only about key bindings") };

    case "min-target":
      return {
        rules: [{ ...rule, min: options.minTarget }],
        entry: entry(
          "changed",
          `the smallest target grows from ${rule.min} to ${options.minTarget}`
        ),
      };

    case "machines-sound":
    case "press-covered":
      return {
        rules: [rule],
        entry: entry("kept", "same rule; the touch profile changes which events and facts exist"),
      };

    case "custom":
      return {
        rules: [rule],
        entry: entry(
          "judgement",
          "checked in code, so the transformation cannot read what it asks"
        ),
      };

    default:
      return { rules: [rule], entry: entry("kept", "does not depend on the input device") };
  }
}

/**
 * Moves a rule set to touch input with no keyboard. The result is checked under the touch
 * profile, which is what makes a hotkey stop counting as a route and makes a gesture that needs
 * a key or a modifier unreachable.
 */
export function toTouch(
  rules: RuleSet,
  options: TouchOptions
): { rules: RuleSet; log: TransformEntry[] } {
  const out: Rule[] = [];
  const log: TransformEntry[] = [];
  for (const rule of rules.rules) {
    const result = one(rule, options);
    out.push(...result.rules);
    log.push(result.entry);
  }

  if (!rules.rules.some((rule) => rule.kind === "min-target")) {
    out.push({
      kind: "min-target",
      id  : "touch.min-target",
      why : "A fingertip covers far more of the screen than a pointer does.",
      min : options.minTarget,
    });
    log.push({
      rule  : "touch.min-target",
      action: "added",
      note  : "the desktop set had no size rule",
    });
  }
  out.push({
    kind: "max-controls",
    id  : "touch.toolbar-fits",
    why : "Buttons large enough to press leave room for few of them in one row.",
    role: "tool-button",
    max : options.maxToolButtons,
  });
  log.push({
    rule  : "touch.toolbar-fits",
    action: "added",
    note  : "a consequence of the larger targets on a narrow screen",
  });

  return { rules: { name: rules.name, rules: out, profile: TOUCH }, log };
}

/** Renders a transformation log, grouped by what happened to each rule. */
export function transformText(log: readonly TransformEntry[]): string {
  const order: TransformEntry["action"][] = ["kept", "changed", "dropped", "judgement", "added"];
  const lines: string[] = [];
  for (const action of order) {
    const group = log.filter((entry) => entry.action === action);
    if (group.length > 0) {
      lines.push(`${action} (${group.length})`);
      lines.push(...group.map((entry) => `  ${entry.rule}: ${entry.note}`));
    }
  }
  return lines.join("\n");
}
