import { type MeasuredControl } from "../../paint/uxmodel/touch_measure";
import { type ChromeCount } from "../../scripts/uxadapter/types";
import { type CustomResult, type Model, type Rule } from "../../scripts/uxmodel/model";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { changedPaths, changedScopes } from "../../scripts/uxmodel/trace_values";

// The rules that only matter on touch, written as code over what the page measured of each drawn
// control. The measurements are no facts of the model, so the transformation cannot move them.
// Each rule is described in documentation/plans/2026-12-20-paint-stage-7-rules.md

type CustomRule = Extract<Rule, { kind: "custom" }>;

/** What a rule set for touch reads beside the model and the snapshot. */
export interface TouchSide {
  /** Each drawn control of the snapshot's state. */
  readonly controls: readonly MeasuredControl[];
  /** The controls in view after each scroll that a control out of view needed. */
  readonly scrolled?: readonly (readonly MeasuredControl[])[];
  /** How wide the area is that takes a press on each shape, in CSS pixels. */
  readonly shapes: readonly { readonly shape: number; readonly run: number }[];
  /** The chrome drawn in each state the reader entered, by scope and state. */
  readonly chrome: Readonly<Record<string, Readonly<Record<string, ChromeCount>>>>;
  /** Pairs of states, the first before something opened and the second after it closed. */
  readonly closings: readonly (readonly [string, string])[];
}

const px = (n: number) => `${Math.round(n * 100) / 100} px`;
// half a pixel of overlap is rounding, not layout
const SLACK = 0.5;

function rule(id: string, why: string, text: string, check: CustomRule["check"]): CustomRule {
  return { kind: "custom", id, why, text, reads: {}, check };
}

/** By how much the visible parts of two controls overlap, 0 where they do not. */
function overlapOf(a: MeasuredControl, b: MeasuredControl): number {
  const [ax, ay, aw, ah] = a.seen;
  const [bx, by, bw, bh] = b.seen;
  const dx = Math.max(ax, bx) - Math.min(ax + aw, bx + bw);
  const dy = Math.max(ay, by) - Math.min(ay + ah, by + bh);
  return Math.max(0, Math.min(-dx, -dy));
}

const centre = ({ box: [x, y, w, h] }: MeasuredControl) => [x + w / 2, y + h / 2] as const;

/** How far a point is from the visible part of a control, 0 inside it. */
function distance([x, y]: readonly [number, number], { seen: box }: MeasuredControl): number {
  const dx = Math.max(box[0] - x, 0, x - (box[0] + box[2]));
  const dy = Math.max(box[1] - y, 0, y - (box[1] + box[3]));
  return Math.hypot(dx, dy);
}

/** The controls of a state as it stands, and those of each part that was scrolled into view. */
const parts = (side: TouchSide) => [side.controls, ...(side.scrolled ?? [])];

/** Why two controls that share no press are too close, or undefined where they are not. */
function crowded(a: MeasuredControl, b: MeasuredControl, min: number): string | undefined {
  const overlap = overlapOf(a, b);
  if (overlap > SLACK) {
    return `overlaps ${b.id} by ${px(overlap)}`;
  }
  const small = (c: MeasuredControl) => Math.min(c.box[2], c.box[3]) < min - SLACK;
  if (!small(a)) {
    return undefined;
  }
  const near = distance(centre(a), b);
  if (near < min / 2 - SLACK) {
    return `is under ${min} px, and ${b.id} is ${px(near)} from its centre`;
  }
  const [ax, ay] = centre(a);
  const [bx, by] = centre(b);
  const between = Math.hypot(ax - bx, ay - by);
  return small(b) && between < min - SLACK
    ? `is under ${min} px, and so is ${b.id}, whose centre is ${px(between)} away`
    : undefined;
}

/** Whether one of two controls is in a popup and the other is not in it, so that it lies above. */
function layered(a: MeasuredControl, b: MeasuredControl, model: Model): boolean {
  const [above, below] = [a, b].map((c) => c.id.slice(0, c.id.indexOf("/")));
  return above !== below && [above, below].some((id) => model.scopes.get(id)?.kind === "popup");
}

/** WCAG 2.5.8's spacing test at a finger's size, and no overlap. */
export function targetSpacing(side: TouchSide, min: number): CustomRule {
  return rule(
    "touch.target-spacing",
    `A finger that aims at one control should not land on the next. The test is WCAG 2.5.8's circle around each small target, at ${min} px (O12, 2026-12-20).`,
    `No control overlaps another it does not hold, and one under ${min} px has a circle ${min} px across to itself. A popup may lie over what is outside it`,
    (model) =>
      parts(side).flatMap((controls) => {
        // what cannot be pressed crowds nothing
        const pressed = controls.filter((c) => c.reached);
        return pressed.map((a): CustomResult => {
          const faults = pressed
            .filter((b) => b !== a && !a.inside.includes(b.id) && !b.inside.includes(a.id))
            .filter((b) => !layered(a, b, model))
            .map((b) => crowded(a, b, min))
            .filter((fault) => fault !== undefined);
          return {
            ok     : faults.length === 0,
            subject: a.id,
            message: faults[0] ?? "has room around it",
            tier   : "snapshot",
          };
        });
      })
  );
}

/** A drawn control in view takes a press at its centre, unless a popup is open over it. */
export function reachedAtCentre(side: TouchSide): CustomRule {
  return rule(
    "touch.reached-at-centre",
    "A finger aims at the middle of what it sees, so what lies over the middle takes the press.",
    "A press at the centre of a drawn control lands on it, unless it is scrolled out of view or an open popup covers it",
    (model) =>
      parts(side)
        .flat()
        .filter((c) => !c.scrolledOut)
        .flatMap((c): CustomResult[] => {
          const over = c.under === undefined ? undefined : model.scopes.get(c.under);
          const covered = over?.kind === "popup" && !c.id.startsWith(`${over.id}/`);
          return covered
            ? []
            : [
                {
                  ok     : c.reached,
                  subject: c.id,
                  message: c.reached
                    ? "a press at its centre lands on it"
                    : `a press at its centre lands in ${c.under ?? "nothing"}`,
                  tier   : "snapshot",
                },
              ];
        })
  );
}

/** A control's text is not cut short. */
export function namesNotClipped(side: TouchSide): CustomRule {
  return rule(
    "touch.names-not-clipped",
    'A name cut to "Ra…" does not say what the control is, and touch has no hover to show the rest.',
    "No text of a drawn control needs more width than it has",
    () =>
      side.controls.map(({ id, cut }): CustomResult => ({
        ok     : cut.length === 0,
        subject: id,
        message:
          cut.length === 0
            ? "its text fits"
            : cut
                .map(({ text, needs, has }) => `"${text}" needs ${px(needs)} and has ${px(has)}`)
                .join("; "),
        tier   : "snapshot",
      }))
  );
}

/** The help picker finds text on every control. */
export function helpEverywhere(side: TouchSide): CustomRule {
  return rule(
    "touch.help-everywhere",
    "The help picker does on touch what a tooltip does on the desktop, so it should answer wherever a control is touched (O6 and O16, 2026-12-20).",
    "The help picker finds text at the centre of every control and at the middle of its label",
    () =>
      parts(side)
        .flat()
        .filter((c) => c.reached)
        .map(({ id, help }): CustomResult => {
          const silent = help.filter(({ text }) => text === "").map(({ at }) => at);
          return {
            ok     : silent.length === 0,
            subject: id,
            message:
              silent.length === 0
                ? "the help picker finds text on it"
                : `the help picker finds nothing at its ${silent.join(" or its ")}`,
            tier   : "snapshot",
          };
        })
  );
}

const chromeText = (c: ChromeCount | undefined) =>
  c === undefined ? "nothing recorded" : JSON.stringify(c).replace(/["{}]/g, "");

/** What a sheet or a popup drew around itself goes when it closes. */
export function chromeFollowsOwner(side: TouchSide): CustomRule {
  return rule(
    "touch.chrome-follows-owner",
    "A border or a tab left behind by something that closed looks like a control and does nothing.",
    "After a sheet or a popup closes, each scope draws the chrome it drew before it opened",
    () =>
      side.closings.flatMap(([before, after]) =>
        Object.entries(side.chrome).flatMap(([scope, byState]): CustomResult[] => {
          const [was, is] = [byState[before], byState[after]];
          // a scope shown on one side only is a sheet or a popup of its own
          return was === undefined || is === undefined
            ? []
            : [
                {
                  ok     : chromeText(was) === chromeText(is),
                  subject: `${scope}: ${after}`,
                  message: `drew ${chromeText(was)} in "${before}" and draws ${chromeText(is)}`,
                  tier   : "static",
                },
              ];
        })
      )
  );
}

/** A shape on the canvas can be pressed with a finger, however thin it is drawn. */
export function canvasPickSlop(side: TouchSide, min: number): CustomRule {
  return rule(
    "touch.canvas-pick-slop",
    `A line one pixel wide is pressed as often as a wide one, so the canvas has to take a press near it (O17, 2026-12-20: ${min} px across, as a control is).`,
    `The area that takes a press on a shape is at least ${min} px across`,
    () =>
      side.shapes.map(({ shape, run }): CustomResult => ({
        // the page samples each quarter of a pixel
        ok     : run >= min - SLACK,
        subject: `shape ${shape}`,
        message: `takes a press across ${px(run)}, and ${min} px are asked`,
        tier   : "snapshot",
      }))
  );
}

/** A scroll changes nothing. Its trace holds nothing but scrolls, one input for each control. */
export const scrollRunsNothing: CustomRule = rule(
  "touch.scroll-runs-nothing",
  "Most of a sheet is controls, so a scroll nearly always starts on one. A control that acts on the press acts on the scroll (O14, 2026-12-20).",
  "A finger that lands on a control and moves 40 px along its scroller changes no state and opens nothing",
  (_model, { trace = [] }) =>
    trace.map((event): CustomResult => {
      const changed = changedPaths(event.before, event.after);
      const scopes = changedScopes(event.before, event.after);
      const opened = scopes === undefined ? [] : [...scopes.opened, ...scopes.closed];
      const did = [
        ...(event.command === undefined ? [] : [`ran ${event.command}`]),
        ...(changed.length === 0 ? [] : [`changed ${changed.join(", ")}`]),
        ...(opened.length === 0 ? [] : [`opened or closed ${opened.join(", ")}`]),
      ];
      return {
        ok     : did.length === 0,
        subject: event.input,
        message: did.length === 0 ? "the scroll changed nothing" : `the scroll ${did.join(", ")}`,
        tier   : "trace",
      };
    })
);

/** Select All and Select None are found in one place, whatever editor claims a selection. */
export const selectAllSamePlace: CustomRule = rule(
  "touch.select-all-same-place",
  "Without keys, a user finds a command by where it is, so one that every editor offers belongs in one place (O5, 2026-12-20).",
  "For each action of the Selection protocol, some one scope holds a control for it that every claiming editor reaches",
  (model) => {
    const claims = model.implementations.filter((impl) => impl.protocol.name === "Selection");
    return ["selectAll", "selectNone"].map((action): CustomResult => {
      const places = claims.map((impl) => {
        const command = impl.actions[action];
        const routes = command === undefined ? [] : model.routesTo(command);
        return new Set(
          routes
            .filter((r) => r.via !== "hotkey" && model.reaches(impl.scope, r.scope))
            .map((r) => r.scope)
        );
      });
      const shared = [...(places[0] ?? [])].filter((scope) => places.every((p) => p.has(scope)));
      return {
        ok     : shared.length > 0,
        subject: `Selection.${action}`,
        message:
          shared.length > 0
            ? `every editor with a selection reaches it in ${shared.sort().join(", ")}`
            : `no one place serves ${claims.map((impl) => impl.scope).join(" and ")}`,
      };
    });
  }
);

/**
 * Whether the input at `at` is a key that went into a text box no control of the model names. A
 * Return leaves the box before the recorder looks, so it counts with the key pressed before it.
 */
function typedOutsideModel(trace: readonly TraceEvent[], at: number): boolean {
  const keys = trace.slice(0, at + 1).filter((event) => event.input.startsWith("key "));
  const last = keys.at(-1);
  if (last === undefined || last !== trace[at]) {
    return false;
  }
  const typed = last.input === "key Return" ? keys.at(-2) : last;
  return typed?.takenBy.startsWith("unknown the screen kept the key") === true;
}

/**
 * `paint.brush-settings-undo-alike` as touch asks it. The panel of a slider makes one undo step of
 * a drag, a press of a button and a typed number. The model holds no control for its text box
 * (N16), so a number typed there reads as a change with no step of its own.
 */
export function panelMayJoinSteps(base: CustomRule): CustomRule {
  return {
    ...base,
    check: (model, evidence) =>
      base.check(model, evidence).map((result): CustomResult => {
        const at = Number(/^input (\d+)/.exec(result.subject ?? "")?.[1]);
        const unknown = typedOutsideModel(evidence.trace ?? [], at);
        return result.ok || !unknown
          ? result
          : {
              ...result,
              ok       : true,
              undecided: true,
              message: `${result.message}, and the key went to a text box the model does not hold, so it may have joined a step`,
            };
      }),
  };
}

/** A gesture whose press changes state has a way back when the system takes the touch away. */
export const pressRestoresOnCancel: CustomRule = rule(
  "touch.press-restores-on-cancel",
  "The system can take a touch away at any moment, for a call or a swipe from the edge. A press may start its op (D2 of stage 4), so the cancel has to put back what the press and the drag changed (O3, 2026-12-20).",
  "Every state a press leads to, through any row, has a row on cancel that restores",
  (model) =>
    [...model.machines.values()].flatMap((machine): CustomResult[] => {
      const held = new Set(
        machine.transitions
          .filter((t) => t.on === "press" && t.from === machine.initial && t.to !== machine.initial)
          .map((t) => t.to)
      );
      for (const state of held) {
        for (const t of machine.transitions) {
          if (t.from === state && t.to !== machine.initial) {
            held.add(t.to);
          }
        }
      }
      return [...held].map((state): CustomResult => {
        const ways = machine.transitions.filter((t) => t.from === state && t.on === "cancel");
        const ok = ways.length > 0 && ways.every((t) => t.restores === true);
        return {
          ok,
          subject: `${machine.id}: ${state}`,
          message: ok
            ? "its cancel row restores"
            : ways.length === 0
              ? "has no row on cancel"
              : "has a cancel row that does not restore",
        };
      });
    })
);
