import { type TransitionDef } from "../uxmodel/machine";
import { type ProtocolDef } from "../uxmodel/model";
import { type Pred, type Term } from "../uxmodel/predicate";
import { type Scalar, type StateType } from "../uxmodel/types";

// plain data the in-page readers produce and the model builder consumes, so the builder can be
// tested without a screen

/** Where a fact in the output came from. */
export type Source =
  | "registry"
  | "keymap"
  | "menu-template"
  | "meta-record"
  | "datapath"
  | "data-api"
  | "area"
  | "dispatch"
  | "declared";

export interface Provenance {
  readonly from: Source;
  /** The object or file the fact was read from, such as a keymap id or a tool class. */
  readonly where: string;
}

/** What the tool registry says about one command. */
export interface CommandFacts {
  /** The toolpath with its arguments, as the app wrote it. */
  readonly id: string;
  /** The tool class's own toolpath, with no arguments. */
  readonly classPath: string;
  /** False when no registry the api lists holds the class path. */
  readonly registered: boolean;
  readonly name?: string;
  readonly modal?: boolean;
  readonly undoable?: boolean;
  readonly hasCanRun?: boolean;
  /** True when `exec` is an async function. Absent when the registry cannot tell. */
  readonly asynchronous?: boolean;
  /** The names of the tooldef's inputs. */
  readonly inputs?: readonly string[];
}

/** One hotkey of a keymap. */
export interface BindingRead {
  readonly chord: string;
  /** The command id. Absent for a hotkey whose action is a callback. */
  readonly command?: string;
}

export interface KeymapRead {
  readonly id: string;
  readonly bindings: readonly BindingRead[];
}

/** Chords of one keymap whose hotkeys take the key and run nothing, and why the app has them. */
export interface InertKeysDecl {
  readonly keymap: string;
  readonly chords: readonly string[];
  readonly why: string;
}

/** The acts of an opener, as the `type` of its tool meta: an app's own subclass of `UXToolMeta`. */
export const OPENER_ACTS = ["opens", "closes", "resizes"] as const;
export type OpenerAct = (typeof OPENER_ACTS)[number];

/** A control built in one area, read from its meta record or its datapath. */
export interface ControlRead {
  /**
   * `menu-row` is a command drawn as a row of a command sheet, and `opener` a control that runs no
   * command and opens, closes or resizes a sheet or a popup.
   */
  readonly kind: "tool-button" | "menu-row" | "opener" | "bound" | "list-box";
  /** What an opener does and to which scope. */
  readonly opener?: { readonly does: OpenerAct; readonly scope: string };
  /** The command a tool button or a menu row runs. */
  readonly command?: string;
  /** The datapath a bound control holds, as the widget holds it. */
  readonly datapath?: string;
  readonly label?: string;
  readonly tooltip?: string;
  readonly hotkey?: string;
  /** False for a control built but not drawn, such as one in a tab that is not open. */
  readonly shown: boolean;
  /** True for a control on a page of a tab container that is not open, one tab press away. */
  readonly inClosedPage?: boolean;
  /** True for one in such a page that the app hid there, so opening the page would not show it. */
  readonly hiddenInPage?: boolean;
  readonly tag: string;
  /**
   * For a bound control, whether its write runs a tool (`app.prop_set` for a widget,
   * `listbox.set_active` for a list box). False when it sets the value directly.
   */
  readonly undoable?: boolean;
}

export interface AreaRead {
  /** The editor class's area name, which is the scope. */
  readonly scope: string;
  readonly title: string;
  readonly areaId: number;
  /** The ids of the keymaps `getKeyMaps()` returned, in order. */
  readonly keymaps: readonly string[];
  readonly onKeydown: boolean;
  readonly controls: readonly ControlRead[];
  /** How many elements each declared family's or undescribed control's selector matched. */
  readonly familyMatches: Readonly<Record<string, number>>;
  /** The drawn chrome the adapter does not describe, by sort. */
  readonly chrome: ChromeCount;
}

/**
 * Drawn controls of the screen's own furniture, which the adapter counts and does not describe:
 * an area docker's editor tabs and its add tab, a tab container's page tabs, panel header
 * toggles, and the borders between areas.
 */
export interface ChromeCount {
  readonly dock: number;
  readonly dockAdd: number;
  readonly page: number;
  readonly panel: number;
  readonly border: number;
}

/** Everything read from the app in one named state. */
export interface StateRead {
  readonly name: string;
  readonly areas: readonly AreaRead[];
  readonly keymaps: readonly KeymapRead[];
  /**
   * The value the data API held for each term outside a list member, as the app holds it. A
   * list is the keys of its members in order.
   */
  readonly values: Readonly<Record<string, unknown>>;
  /** What reading this state found wrong, such as two keymaps that share an id. */
  readonly issues: readonly string[];
  /** The screen's own chrome outside every area, such as the borders between areas. */
  readonly screenChrome?: ChromeCount;
  /** Values the caller reads in each state for the side tables, such as each canvas's view. */
  readonly extras?: Readonly<Record<string, unknown>>;
}

export interface MenuRowRead {
  /** The template entry as the app wrote it. */
  readonly written: string;
  readonly command: string;
  readonly label?: string;
  readonly hotkey?: string;
}

export interface MenuRead {
  readonly title: string;
  readonly rows: readonly MenuRowRead[];
  /** Entries that are code, each with the reason the adapter could not read it. */
  readonly unreadable: readonly string[];
}

/** One datapath of the data API, with the state type its property gives. */
export interface TermRead {
  readonly path: string;
  /** The property's type name, such as `IntProperty`, or `list`. */
  readonly prop: string;
  /** Absent when no state type holds the property. */
  readonly type?: StateType;
  /** True for a path under a list member, such as `doc.layers[n].name`. */
  readonly keyed: boolean;
  /** For an enum, each name with the number the property holds for it. */
  readonly enumValues?: Readonly<Record<string, number>>;
  /** True for a property flagged `readOnly()`, which no widget can write. */
  readonly readOnly?: boolean;
  /** For a list, the names of the structs its members can be. */
  readonly memberStructs?: readonly string[];
  readonly why?: string;
}

/** A kind the caller declares, with the lists whose members are of it. */
export interface KindDecl {
  readonly name: string;
  readonly parent?: string;
  /** Data API lists whose members are of this kind or of a kind declared under it. */
  readonly lists?: readonly string[];
  /** The data API struct the kind stands for, checked against the api. */
  readonly struct?: string;
}

/**
 * A term whose type or unset value the data API cannot give. With `kind` and `shape` it is typed
 * as a reference to that kind; without them it keeps the data API's type and gains `none`.
 */
export interface TermDecl {
  readonly path: string;
  readonly kind?: string;
  readonly shape?: "ref" | "optional" | "set" | "ordered-set";
  /** The value the app holds for none, such as -1. */
  readonly none?: number;
  readonly why: string;
}

/** Controls the builders do not make, declared as a family over a list. */
export interface FamilyDecl {
  readonly scope: string;
  /** The key pattern, `<role>:<Kind>/*`; the kind is checked against the members' kind. */
  readonly pattern: string;
  readonly roles: readonly string[];
  /** The path of the list term whose members the family has. */
  readonly members: string;
  /** The tool class path a press runs, with no arguments; the member is its subject. */
  readonly command?: string;
  /** The input of the command's tooldef that names the member. */
  readonly memberArg?: string;
  /**
   * A CSS selector for the family's elements. In every state it must match once per member in
   * each area of the scope.
   */
  readonly selector: string;
  /**
   * The attribute that holds a member's id, on an element the selector matches or the nearest
   * element above it. A snapshot lists the family's members only when this is given.
   */
  readonly memberAttribute?: string;
  readonly note: string;
  /**
   * A condition on the press that the model cannot hold yet, kept for the step that adds it.
   * A family with one gets no command in the model, which would say every press runs it.
   */
  readonly requiresLater?: string;
}

/** When a control is present, for one that some driven states do not build. */
export interface PresenceDecl {
  /** Node ids, such as `paint_properties/prop:tools.brush.radius`. */
  readonly nodes: readonly string[];
  readonly when: Pred;
  readonly why: string;
}

/** A fact that holds in every state of the app, written with the model's terms. */
export interface InvariantDecl {
  readonly id: string;
  readonly holds: Pred;
  /** The code that reads the fact with no test of its own, and breaks without it. */
  readonly why: string;
  /**
   * A file the app loads that breaks the invariant, when there is one. A later step can load
   * that file and report the breach as a fault of the app.
   */
  readonly brokenByLoading?: string;
}

/** A protocol the caller does not claim, with why a claim would not be true or would bring no rule. */
export interface NotClaimedDecl {
  readonly protocol: string;
  readonly why: string;
}

/**
 * A data API path left out of the model's terms, such as one another term determines. A path
 * ending in `.` leaves out every path under it.
 */
export interface NotModelledDecl {
  readonly path: string;
  readonly why: string;
}

/**
 * An editor that may be shown in several areas at once. Each open editor is an instance with
 * state of its own, read through the data API's list of the editors, keyed by area id.
 */
export interface InstanceDecl {
  /** The editor's scope: its area name. */
  readonly scope: string;
  /** The list datapath holding each open editor of the scope, keyed by its area id. */
  readonly list: string;
  /** The fields of a list member that each instance holds alone; each is a term `<list>[n].<field>`. */
  readonly fields: readonly string[];
  readonly why: string;
}

/** Terms that constrain each other in a way the predicate language cannot write. */
export interface UntoldTieDecl {
  readonly terms: readonly string[];
  readonly why: string;
}

/** A tool whose exec starts work it does not await, which the registry cannot show. */
export interface FinishesLaterDecl {
  readonly tool: string;
  readonly why: string;
}

/** A control the language cannot describe, kept out of the model with the reason. */
export interface UndescribedDecl {
  readonly scope: string;
  readonly name: string;
  /** A CSS selector for its elements, which must match in some state. */
  readonly selector: string;
  readonly why: string;
}

/**
 * A part of the screen read as a scope of its own: a bar inside or beside an editor, or a popup the
 * app draws. The area that holds a part does not read the part's controls.
 */
export interface PartDecl {
  readonly scope: string;
  readonly title: string;
  readonly kind: "header" | "popup";
  /** A CSS selector for the part's element, which at most one drawn element matches. */
  readonly selector: string;
  /** The scope that holds the control which opens a popup. */
  readonly parent?: string;
  /** Controls whose command opens the popup, by node id. */
  readonly openedBy?: readonly string[];
  readonly why: string;
}

/** What an editor's area is, where it is no plain editor: a bar always in reach, or a sheet. */
export interface AreaKindDecl {
  readonly scope: string;
  readonly kind: "header" | "popup";
  /** The scope that holds the control which opens a sheet. */
  readonly parent?: string;
  /** Reads the controls beside the editor in its frame with it, such as those of a sheet's head. */
  readonly frame?: boolean;
  readonly why: string;
}

/** How the app's screen is divided into scopes, where its editors do not say it. */
export interface ShellDecl {
  /** Bars and popups no area is the whole of, each a scope of its own. */
  readonly parts?: readonly PartDecl[];
  /** The areas that are bars or sheets rather than editors. */
  readonly areas?: readonly AreaKindDecl[];
  /**
   * A CSS selector for an element that passes a press anywhere on it to the one control it holds,
   * such as a tile. The control is measured and tested for a press as large as that element.
   */
  readonly pressedThrough?: string;
}

/** The keys an editor's own `on_keydown` takes, which the adapter cannot read. */
export interface HandlerDecl {
  readonly scope: string;
  readonly keys: readonly string[];
  readonly note: string;
}

/**
 * Terms a control writes that its datapath does not name, such as a list box's active item, or
 * the term that holds which sheet an opener left open.
 */
export interface ControlWritesDecl {
  readonly node: string;
  readonly writes: readonly string[];
  /**
   * Terms the write moves and does not set, such as the undo stack an undoable write pushes. A
   * consequence may be read-only; a term in `writes` may not.
   */
  readonly consequences?: readonly string[];
  readonly note: string;
}

/**
 * Terms read through a selecting term, such as the active brush's fields through
 * `tools.activeBrush`. A control that writes the selecting term changes its views too.
 */
export interface ViewDecl {
  /** The selecting term. Absent when no term names what is selected. */
  readonly through?: string;
  /** Path prefixes of the terms read through it, such as `tools.brush.`. */
  readonly views: readonly string[];
  readonly note: string;
}

/** Why a registered tool that no route names is still part of the app, or is not. */
export type ToolSort = "gesture" | "raw handler" | "run by bound widgets" | "library only";

export interface ToolSortDecl {
  readonly tool: string;
  readonly sort: ToolSort;
  readonly why: string;
}

/**
 * The predicate builders a hand declaration is written with. Each names a term by its path, and
 * the adapter resolves the path to the model's own term; a path the model lacks fails the read.
 */
export interface PathPreds {
  and(...args: Pred[]): Pred;
  or(...args: Pred[]): Pred;
  not(arg: Pred): Pred;
  eq(path: string, value: Scalar): Pred;
  oneOf(path: string, ...values: Scalar[]): Pred;
  isEmpty(path: string): Pred;
  nonEmpty(path: string): Pred;
  atLeast(path: string, n: number): Pred;
  contains(path: string, value: Scalar): Pred;
  within(path: string, of: string): Pred;
  memberOf(path: string, of: string): Pred;
}

/**
 * What a command may change. `writes` names the terms by path, an empty list saying it changes
 * none; `outside` says what it changes that no term holds, such as pixels, the clipboard or a
 * file. Absent `writes` means the command does not say.
 */
export interface CommandWrites {
  readonly writes?: readonly string[];
  readonly outside?: string;
}

/**
 * When a command may run, written beside the `canRun` it describes, and what it may change.
 * `requires` is a closed precondition, which must be true exactly where `canRun` lets the command
 * run. Where none can be written, `opaque` says why, and `reads` names the terms the answer may
 * change with. A tool with no `canRun` has neither, and its entry says only what it writes.
 */
export type Availability = CommandWrites &
  (
    | { readonly requires: (p: PathPreds) => Pred; readonly opaque?: undefined }
    | {
        readonly opaque: string;
        readonly reads?: readonly string[];
        readonly requires?: undefined;
      }
    | {
        readonly writes: readonly string[];
        readonly requires?: undefined;
        readonly opaque?: undefined;
      }
  );

/** A protocol an editor claims, with its slots and actions named by path and by command id. */
export interface ClaimDecl {
  readonly protocol: ProtocolDef;
  readonly scope: string;
  /** Tells two claims of one protocol in one scope apart. */
  readonly as?: string;
  /** The declared kind the claim is over, by name. */
  readonly kind?: string;
  /** For each slot whose type the claim chooses, the path of the term whose type it takes. */
  readonly types?: Readonly<Record<string, string>>;
  /** The term bound to each slot, by path. */
  readonly state: Readonly<Record<string, string>>;
  /** The command bound to each action, by id. */
  readonly actions: Readonly<Record<string, string>>;
  readonly why: string;
}

/** Everything the caller writes by hand. Each name in it is checked against the app. */
/** A fact a machine's guard reads from an input, with the values it takes. */
export interface FactDecl {
  readonly name: string;
  /** `bool`, or the names of an enum's values. */
  readonly values: "bool" | readonly string[];
  /** The enum type's name, for a fact with named values. */
  readonly typeName?: string;
}

/**
 * A machine the app runs on a surface. Its transitions are written over terms through `p`, and
 * over the declared facts through `fact`, so that a name the app does not have fails the check.
 */
export interface MachineDecl {
  readonly id: string;
  readonly initial: string;
  /** When the machine is live; absent means always. */
  readonly live?: (p: PathPreds) => Pred;
  readonly transitions: (p: PathPreds, fact: (name: string) => Term) => readonly TransitionDef[];
  /** The terms each handler writes, by path. */
  readonly writes?: Readonly<Record<string, readonly string[]>>;
  /** What the machine's gestures do in code its rows cannot state, each with the reason. */
  readonly unreadable?: readonly string[];
}

/** An element of a scope that takes pointer input, and the machines that run on it. */
export interface SurfaceDecl {
  readonly scope: string;
  /** The node's key, `surface:<name>`. */
  readonly key: string;
  /** A CSS selector for the element, which matches at most once in each area of the scope. */
  readonly selector: string;
  readonly machines: readonly string[];
  /** The listeners on the element that no machine describes. */
  readonly rawHandlers: number;
  readonly why: string;
}

export interface Declarations {
  readonly kinds?: readonly KindDecl[];
  readonly terms?: readonly TermDecl[];
  readonly families?: readonly FamilyDecl[];
  readonly undescribed?: readonly UndescribedDecl[];
  readonly handlers?: readonly HandlerDecl[];
  readonly controlWrites?: readonly ControlWritesDecl[];
  /**
   * Terms that every control which writes anything changes as well, such as a derived
   * unsaved-changes flag. Unlike `controlWrites` they may be read-only, since no control sets
   * them directly.
   */
  readonly controlSideWrites?: { readonly terms: readonly string[]; readonly note: string };
  readonly views?: readonly ViewDecl[];
  /** Registered tools that no route the adapter reads names, each sorted by why. */
  readonly toolSorts?: readonly ToolSortDecl[];
  /** Conditions for keymaps returned only in some states, by keymap id. */
  readonly keymapConditions?: (p: PathPreds) => Readonly<Record<string, Pred>>;
  /**
   * The chords the screen keymap binds only in some states, by the id of the keymap whose
   * condition holds in exactly those states, for an app that rebuilds the screen keymap.
   */
  readonly screenKeysWhen?: Readonly<Record<string, readonly string[]>>;
  /** Hotkeys that take their key and run nothing, which the model reads as inert bindings. */
  readonly inertKeys?: readonly InertKeysDecl[];
  /** Conditions for controls built only in some states. */
  readonly presenceConditions?: (p: PathPreds) => readonly PresenceDecl[];
  /** The only terms each sort of condition may read, so a stray one is refused. */
  readonly conditionTerms?: {
    readonly keymap?: readonly string[];
    readonly presence?: readonly string[];
  };
  readonly invariants?: (p: PathPreds) => readonly InvariantDecl[];
  /** When each command whose tool has a `canRun` may run, by command id. */
  readonly availability?: Readonly<Record<string, Availability>>;
  /** The protocols the app's editors claim. */
  readonly claims?: readonly ClaimDecl[];
  /** Protocols the app might be expected to claim and does not. */
  readonly notClaimed?: readonly NotClaimedDecl[];
  readonly notModelled?: readonly NotModelledDecl[];
  readonly untoldTies?: readonly UntoldTieDecl[];
  readonly finishesLater?: readonly FinishesLaterDecl[];
  /** The paths of the terms an input may change when its command refuses it. */
  readonly refusalWrites?: readonly string[];
  /** Editors that may be shown more than once, with the state each instance holds alone. */
  readonly instances?: readonly InstanceDecl[];
  /** The facts the machines' guards read. */
  readonly facts?: readonly FactDecl[];
  readonly machines?: readonly MachineDecl[];
  readonly surfaces?: readonly SurfaceDecl[];
  readonly shell?: ShellDecl;
}
