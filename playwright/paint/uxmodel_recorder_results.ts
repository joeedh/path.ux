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
  "true of the app and honestly withheld: the second pointer's release closed with its change notification not yet flushed, so the panel was not yet rebuilt; the record says it had not settled";
const WRONG_CANVAS =
  'true of the app: an update pass leaves ctx.canvas on the last canvas in screen order, so View > Zoom In zooms that canvas and not the one in use; pinned by "FAULT: after an update pass a View menu command acts on the last canvas in screen order" (faults_pinned.spec.ts)';
const REFUSAL_WRITE =
  "a fault of the checker, reported: trace.declared-writes holds a refused input (ran false) to the command's writes, so the refusal reporter's write of lastRefusal (paint/app.ts, setRefusalReporter) is charged to layer.delete(), which did not run; the model has no place but a machine's refusal row to say what a refusal writes";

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
  "edge-refusals": {
    violated: {
      "command-writes:layer.delete() layer.delete(): input 3 (click paint_layers/cmd:layer.delete()): layer.delete() changed lastRefusal, which it does not declare":
        REFUSAL_WRITE,
      "conformance.writes commands: input 3 (click paint_layers/cmd:layer.delete()): layer.delete() changed lastRefusal, which it does not declare":
        REFUSAL_WRITE,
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
  "gesture-a-second-pointer-during-a-pick": {
    violated: {
      "conformance.machines machines: input 6 (pointer down paint_canvas/surface:view): canvas.shape started in idle but the machine was in moving":
        SECOND_PICK,
      "conformance.machines machines: input 9 (pointer up paint_canvas/surface:view): canvas.shape started in moving but the machine was in idle":
        SECOND_PICK,
    },
    withdrawn: {
      "conformance.presence paint_properties/cmd:shape.order(dir=-1): paint_properties/cmd:shape.order(dir=-1) is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/cmd:shape.order(dir=1): paint_properties/cmd:shape.order(dir=1) is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].fill: paint_properties/prop:doc.shapes[n].fill is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].stroke: paint_properties/prop:doc.shapes[n].stroke is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].strokeWidth: paint_properties/prop:doc.shapes[n].strokeWidth is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].useFill: paint_properties/prop:doc.shapes[n].useFill is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].useStroke: paint_properties/prop:doc.shapes[n].useStroke is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].x1: paint_properties/prop:doc.shapes[n].x1 is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].x2: paint_properties/prop:doc.shapes[n].x2 is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].y1: paint_properties/prop:doc.shapes[n].y1 is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
      "conformance.presence paint_properties/prop:doc.shapes[n].y2: paint_properties/prop:doc.shapes[n].y2 is absent in the state after input 8 in instance paint_canvas#1 of paint_canvas, and its condition tools.mode = SHAPE and doc.activeShape is not empty holds there, but input 8 (pointer up paint_canvas/surface:view) had not settled when the state after it was recorded: it was waiting on a notification flush":
        PICK_UNSETTLED,
    },
  },
  "gesture-a-second-pointer-during-a-stroke": {
    violated: {
      "conformance.machines machines: input 3 (pointer down paint_canvas/surface:view): canvas.paint started in idle but the machine was in stroking":
        SECOND_STROKE,
      "conformance.machines machines: input 6 (pointer move paint_canvas/surface:view): canvas.paint started in stroking but the machine was in idle":
        SECOND_STROKE,
    },
  },
  "gesture-a-touch-press-while-the-mouse-stroke-starts-late": {
    violated: {
      "conformance.machines machines: input 5 (other gesture canvas.paint 5): canvas.paint started in idle but the machine was in stroking":
        STUCK_STROKE,
    },
  },
  "gesture-two-quick-clicks-each-stroke-started-late": {
    violated: {
      "conformance.machines machines: input 7 (other gesture canvas.paint 5): canvas.paint started in idle but the machine was in stroking":
        STUCK_STROKE,
    },
  },
};
