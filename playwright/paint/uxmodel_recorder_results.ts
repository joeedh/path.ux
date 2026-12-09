// The checker's verdicts on each recorded session, each with why it is so: true of the app and
// pinned by which test, or left for step 4.8 with why it is not a fault of the recorder or the
// description. A session with no pinned fault has none that come from the recorder's own doubt

/** The results a session is to give, by `rule subject: message`, each with its reason. */
export interface Expected {
  readonly violated?: Readonly<Record<string, string>>;
  readonly withdrawn?: Readonly<Record<string, string>>;
}

// the reasons shared by many results
const RELEASE_UNDRAWN =
  "true of the app and honestly withheld: the release closed when the key came, before the shape's panel was drawn; the record says it had not settled, and the key waited for the drawing";

/** The shape panel's controls, which a release that makes a shape active draws. */
const SHAPE_PANEL = [
  "cmd:shape.order(dir=-1)",
  "cmd:shape.order(dir=1)",
  ...["fill", "stroke", "strokeWidth", "useFill", "useStroke", "x1", "x2", "y1", "y2"].map(
    (field) => `prop:doc.shapes[n].${field}`
  ),
];

/**
 * The withdrawals of the shape panel's presence after a release that had not settled. What it was
 * waiting on is left out, since the comparison leaves it out (expectResults).
 */
function panelWithheld(input: number, reason: string): Record<string, string> {
  return Object.fromEntries(
    SHAPE_PANEL.map((control) => [
      `conformance.presence paint_properties/${control}: paint_properties/${control} is absent in the state after input ${input} in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input ${input} (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on …`,
      reason,
    ])
  );
}

/** The results every session gives, from the model alone, and the model's problems. */
export const STATIC: Expected & { readonly problems?: Readonly<Record<string, string>> } = {
  // the commands with no menu or button route are waived in the rule set (ROUTE_WAIVERS)
  violated: {},
};

/** Each session's own results, by the name its trace is written under. */
export const RESULTS: Readonly<Record<string, Expected>> = {
  "settle-create-then-key": { withdrawn: panelWithheld(6, RELEASE_UNDRAWN) },
  "settle-pick-then-key"  : { withdrawn: panelWithheld(6, RELEASE_UNDRAWN) },
};
