// The checker's verdicts on each recorded session, each with why it is so: true of the app and
// pinned by which test, or left for step 4.8 with why it is not a fault of the recorder or the
// description. A session with no pinned fault has none that come from the recorder's own doubt

/** The results a session is to give, by `rule subject: message`, each with its reason. */
export interface Expected {
  readonly violated?: Readonly<Record<string, string>>;
  readonly withdrawn?: Readonly<Record<string, string>>;
}

// the reasons shared by many results
const HOTKEY_ONLY =
  "true of the app: its one route is a hotkey; pinned in the golden view tests/uxadapter/views/paint.findings.txt (uxmodel_snapshots.spec.ts)";
const PROP_HOTKEY =
  "true of the app: its one route is a hotkey, since the header's icon buttons write the property (tools.mode, tools.shapeTool) and run no command; pinned in the golden view paint.findings.txt";
const GESTURE_ONLY =
  "left for step 4.8: a gesture command has no menu or button route by nature, and whether the house rule should ask one of it is a question of the rules, not of the recorder or the description";
const SECOND_STROKE =
  'true of the app: a second pointer\'s press starts a second run of the machine from idle while the first is out of it; pinned by "FAULT: a second pointer during a stroke starts a second stroke" (faults_pinned.spec.ts)';
const SECOND_PICK =
  'true of the app: a second pointer\'s press starts a second run of the machine from idle while the first is out of it; pinned by "FAULT: a second pointer during a pick drags a second shape" (faults_pinned.spec.ts)';
const STUCK_STROKE =
  'true of the app: a stroke whose start comes after its release stays in stroking, and the next late start begins a second run from idle; pinned by "FAULT: a click while the toolstack\'s lock is busy leaves a stroke running with no button held" (faults_pinned.spec.ts)';
const PICK_UNSETTLED =
  "true of the app and honestly withheld: the second pointer's release closed before its change was drawn, so the panel was not yet rebuilt; the record says it had not settled";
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
const WRONG_CANVAS =
  'true of the app: an update pass leaves ctx.canvas on the last canvas in screen order, so View > Zoom In zooms that canvas and not the one in use; pinned by "FAULT: after an update pass a View menu command acts on the last canvas in screen order" (faults_pinned.spec.ts)';
const SECOND_RUN =
  "the trace's steps for one canvas do not form one run, which is the pinned second-pointer fault showing a second time";

/** The results every session gives, from the model alone, and the model's problems. */
export const STATIC: Expected & { readonly problems?: Readonly<Record<string, string>> } = {
  violated: {
    "house.every-command-is-visible brush.step_radius(dir=-1): needs a route by menu or button; has hotkey":
      HOTKEY_ONLY,
    "house.every-command-is-visible brush.step_radius(dir=1): needs a route by menu or button; has hotkey":
      HOTKEY_ONLY,
    "house.every-command-is-visible paint.stroke: needs a route by menu or button; has gesture":
      GESTURE_ONLY,
    "house.every-command-is-visible shape.add: needs a route by menu or button; has gesture":
      GESTURE_ONLY,
    "house.every-command-is-visible shape.select: needs a route by menu or button; has gesture":
      GESTURE_ONLY,
    "house.every-command-is-visible shape.translate(dx=-1): needs a route by menu or button; has hotkey":
      HOTKEY_ONLY,
    "house.every-command-is-visible shape.translate(dx=1): needs a route by menu or button; has hotkey":
      HOTKEY_ONLY,
    "house.every-command-is-visible shape.translate(dy=-1): needs a route by menu or button; has hotkey":
      HOTKEY_ONLY,
    "house.every-command-is-visible shape.translate(dy=1): needs a route by menu or button; has hotkey":
      HOTKEY_ONLY,
    "house.every-command-is-visible shape.translate: needs a route by menu or button; has gesture":
      GESTURE_ONLY,
    "house.every-command-is-visible toolmode.set(mode='PAINT'): needs a route by menu or button; has hotkey":
      PROP_HOTKEY,
    "house.every-command-is-visible toolmode.set(mode='SHAPE'): needs a route by menu or button; has hotkey":
      PROP_HOTKEY,
    "house.every-command-is-visible toolmode.set_shape_tool(tool='ELLIPSE'): needs a route by menu or button; has hotkey":
      PROP_HOTKEY,
    "house.every-command-is-visible toolmode.set_shape_tool(tool='LINE'): needs a route by menu or button; has hotkey":
      PROP_HOTKEY,
    "house.every-command-is-visible toolmode.set_shape_tool(tool='RECT'): needs a route by menu or button; has hotkey":
      PROP_HOTKEY,
    "house.every-command-is-visible toolmode.set_shape_tool(tool='SELECT'): needs a route by menu or button; has hotkey":
      PROP_HOTKEY,
  },
};

/** Each session's own results, by the name its trace is written under. */
export const RESULTS: Readonly<Record<string, Expected>> = {
  "in-use-layers": {
    violated: {
      "command-writes:view.zoom(dir=1) view.zoom(dir=1): input 5 (click menu.View/cmd:view.zoom(dir=1)): view.zoom(dir=1) changed canvases[n].zoom@paint_canvas#1, canvases[n].panX@paint_canvas#1, canvases[n].panY@paint_canvas#1, which it does not declare":
        WRONG_CANVAS,
      "conformance.writes commands: input 5 (click menu.View/cmd:view.zoom(dir=1)): view.zoom(dir=1) changed canvases[n].zoom@paint_canvas#1, canvases[n].panX@paint_canvas#1, canvases[n].panY@paint_canvas#1, which it does not declare":
        WRONG_CANVAS,
    },
  },
  "edge-wrong-canvas": {
    violated: {
      "command-writes:view.zoom(dir=1) view.zoom(dir=1): input 3 (click menu.View/cmd:view.zoom(dir=1)): view.zoom(dir=1) changed canvases[n].zoom@paint_canvas#1, canvases[n].panX@paint_canvas#1, canvases[n].panY@paint_canvas#1, which it does not declare":
        WRONG_CANVAS,
      "conformance.writes commands: input 3 (click menu.View/cmd:view.zoom(dir=1)): view.zoom(dir=1) changed canvases[n].zoom@paint_canvas#1, canvases[n].panX@paint_canvas#1, canvases[n].panY@paint_canvas#1, which it does not declare":
        WRONG_CANVAS,
    },
  },
  "settle-create-then-key": { withdrawn: panelWithheld(6, RELEASE_UNDRAWN) },
  "settle-pick-then-key": { withdrawn: panelWithheld(6, RELEASE_UNDRAWN) },
  "gesture-a-second-pointer-during-a-pick": {
    violated: {
      "conformance.machines machines: input 6 (pointer down paint_canvas/surface:view): this step of canvas.shape in paint_canvas#1 starts in idle, and the step before it for that copy (input 5) ended in moving":
        SECOND_PICK,
      "conformance.machines machines: input 9 (pointer up paint_canvas/surface:view): this step of canvas.shape in paint_canvas#1 starts in moving, and the step before it for that copy (input 8) ended in idle":
        SECOND_RUN,
    },
    withdrawn: panelWithheld(8, PICK_UNSETTLED),
  },
  "gesture-a-second-pointer-during-a-stroke": {
    violated: {
      "conformance.machines machines: input 3 (pointer down paint_canvas/surface:view): this step of canvas.paint in paint_canvas#1 starts in idle, and the step before it for that copy (input 2) ended in stroking":
        SECOND_STROKE,
      "conformance.machines machines: input 6 (pointer move paint_canvas/surface:view): this step of canvas.paint in paint_canvas#1 starts in stroking, and the step before it for that copy (input 5) ended in idle":
        SECOND_RUN,
    },
  },
  "gesture-a-touch-press-while-the-mouse-stroke-starts-late": {
    violated: {
      "conformance.machines machines: input 5 (other gesture canvas.paint 5): this step of canvas.paint in paint_canvas#1 starts in idle, and the step before it for that copy (input 4) ended in stroking":
        STUCK_STROKE,
    },
  },
  "gesture-two-quick-clicks-each-stroke-started-late": {
    violated: {
      "conformance.machines machines: input 7 (other gesture canvas.paint 5): this step of canvas.paint in paint_canvas#1 starts in idle, and the step before it for that copy (input 6) ended in stroking":
        STUCK_STROKE,
    },
  },
};
