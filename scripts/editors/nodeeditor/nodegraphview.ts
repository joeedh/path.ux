import { UIBase } from "../../core/ui_base";
import type { UIBaseDefinition } from "../../core/ui_base";
import type { Vector2 } from "../../path-controller/util/vectormath";
import { Container } from "../../core/ui";
import { IContextBase } from "../../core/context_base";
// The plain imports keep the widget modules' module-scope internalRegister
// calls; a type-only use would let the transpiler elide them.
import "../../widgets/ui_panzoom";
import "./linkcanvas";
import type { PanZoomContainer } from "../../widgets/ui_panzoom";
import { Graph } from "../../graph/graph";
import { GroupInputNode, GroupNode, GroupOutputNode } from "../../graph/group";
import { Node as GraphNode } from "../../graph/node";
import type { NodePropName } from "../../graph/node";
import type { GraphId, SocketDir } from "../../graph/graph_types";
import { HotKey } from "../../path-controller/util/simple_events";
import "./nodeframe";
import type { NodeFrame } from "./nodeframe";
import { BUILD_NOW_FRAMES, EditorLoader } from "./editorloader";
import type { LinkCanvas } from "./linkcanvas";
import { AsyncGateHandler, ToolOpDelegate } from "./delegate";
import type { GraphEdit, NodeGraphDelegate } from "./delegate";
import { LinkDrag } from "./linkdrag";
import { BoxSelectModalHandler, BoxSelectModalOp } from "./gesture_ops";
import { addMenuItems, buildAddNodeMenu } from "./addmenu";
import type { AddMenuItem } from "./addmenu";
import { Menu } from "../../menu/menu";
import { createMenu, startMenu } from "../../menu/menu_ops";
import { t } from "../../core/theme_schema";
import { buildAddSocketRow, buildForwardedUI, forwardedSignature } from "./groupui";
import { buildCrumbs } from "./crumbs";
import { LevelPasses, levelOf, walkDescent } from "./levels";
import type { DescentEntry, Level, NodeGraphViewState } from "./levels";
import { layoutLinks, linkKey, pickLink } from "./viewlinks";
import type { LinkRef, ScreenLink } from "./viewlinks";
import { FrameGestures } from "./framegestures";
import { nodeMenuTemplate, propRowKey } from "./nodemenu";
import { packNodes } from "./arrange";
import { wrapGraphContext } from "./graphcontext";
import type { ViewGraphContext } from "./graphcontext";

export { LEVEL_PILL_TEXT } from "./levels";
export type { DescentEntry, Level, NodeGraphViewState } from "./levels";
export { LINK_PICK_PX, linkKey } from "./viewlinks";
export type { LinkRef } from "./viewlinks";
export { DOUBLE_PRESS_MS } from "./framegestures";

function isProxy(node: GraphNode): node is GroupInputNode | GroupOutputNode {
  return node instanceof GroupInputNode || node instanceof GroupOutputNode;
}

/**
 * Main node graph widget. It is a plain internally-registered widget, so any
 * host — an Area subclass, a dialog, a dock panel — can create and embed one.
 * Drag gestures (node move, box select, link drag) run as modal ToolOps the
 * view spawns on pointerdown; see gesture_ops.ts. Every mutating gesture
 * routes through {@link delegate}; the view itself never writes the graph.
 */
export class NodeGraphView<CTX extends IContextBase = IContextBase> extends Container<
  CTX,
  "NodeGraphView"
> {
  declare graphContext: ViewGraphContext<CTX>;
  delegate: NodeGraphDelegate = new ToolOpDelegate();

  graphPath = "";
  rootGraph: Graph | undefined = undefined;

  /** The steps from the root graph down to the graph on screen. */
  descent: DescentEntry[] = [];

  /**
   * The save-and-resolve pass in flight, if any: the definition being edited is
   * saved through the root graph's groupSaver and every instance reconciled. Awaited
   * by a caller that needs the instances current.
   */
  pendingResolve: Promise<void> | undefined = undefined;

  /** Why the last dispatched edit was refused; a host shows it beside the control that asked. */
  lastRefusal: string | undefined = undefined;

  selection = new Set<GraphId>();

  /** The selected links, by {@link linkKey}; pruned against the live graph. */
  linkSelection = new Set<string>();

  frames = new Map<GraphId, NodeFrame<CTX>>();

  panzoom!: PanZoomContainer<CTX>;
  links!: LinkCanvas<CTX>;
  linkDrag!: LinkDrag<CTX>;

  /**
   * Builds the value editors in frames over time, for the nodes in and near the view, rather
   * than all of them in syncGraph. Until then a frame shows placeholders of the same height.
   * Set it before adding nodes. `createUI` and `customPropUX` callbacks then run later, or never
   * for a node the user doesn't look at. Frames far outside the view aren't painted. The
   * "editorsloaded" event fires when nothing near the view is missing anymore.
   */
  lazyEditors = false;

  /** Answers the node types that Replace… and openAddMenu offer. It's called for each menu. */
  nodeItems: () => AddMenuItem[] = addMenuItems;

  /**
   * The socket types a definition's add-socket rows offer, as registered type names. Undefined
   * offers every type. Set it before the view is initialized, which for a `NodeEditor` subclass
   * means before `super.init()`. A copied editor builds its rows there.
   */
  socketTypes: readonly string[] | undefined = undefined;

  private _loader = new EditorLoader<CTX>(this);
  private _sizeObserver: ResizeObserver | undefined;

  private _crumbs!: HTMLDivElement;
  private _pendingView: NodeGraphViewState | undefined = undefined;

  /** The links on screen, kept for picking; rebuilt with every repaint. */
  private _linkRefs: ScreenLink[] = [];

  private _linksPending = false;

  private _passes = new LevelPasses<CTX>(this);
  private _gestures = new FrameGestures<CTX>(this);

  /** The forwarded-UI signature each group frame was built with. */
  private _forwardedSigs = new WeakMap<NodeFrame<CTX>, string>();

  static define(): UIBaseDefinition {
    return {
      tagname: "nodegraphview-x",
      style  : "nodegraphview",
      theme: {
        "background-color"  : t.color,
        BoxSelectBorder     : t.color,
        BoxSelectBG         : t.color,
        // Read by the editor shell for the group designer's missing-entry flag.
        ErrorColor          : t.color,
        CrumbBG             : t.color,
        CrumbFont           : t.font,
        CrumbActiveFont     : t.font,
        LevelDefinitionColor: t.color,
        LevelInstanceColor  : t.color,
      },
    };
  }

  private checkGraphContext() {
    if (this.graphContext) {
      return;
    }

    this.graphContext = wrapGraphContext(this, this.ctx);
  }

  init() {
    super.init();

    this.checkGraphContext();

    this.style.display = "flex";
    this.style.flexDirection = "column";
    this.style.width = "100%";
    this.style.height = "100%";

    this._crumbs = document.createElement("div");
    this._crumbs.className = "nodeeditor-crumbs";
    this._crumbs.style.cssText =
      "display: flex; gap: 2px; padding: 2px 6px; align-items: center; flex: 0 0 auto;";
    this.shadow.appendChild(this._crumbs);

    this.panzoom = UIBase.createElement("panzoom-x") as PanZoomContainer<CTX>;
    this.panzoom.parentWidget = this;
    this.shadow.appendChild(this.panzoom);
    this.panzoom.ctx = this.ctx;
    this.panzoom.checkInit();
    this.panzoom.style.flexGrow = "1";
    this.panzoom.style.minHeight = "0";

    this.links = UIBase.createElement("nodelinkcanvas-x") as LinkCanvas<CTX>;
    this.links.ctx = this.ctx;
    this.panzoom.addUnderlay(this.links);
    this.links.checkInit();

    this.panzoom.addEventListener("transform", () => {
      this._redrawLinksSoon();
      if (this.lazyEditors) {
        this._loader.transformChanged();
      }
    });

    this._observeSize();

    this.panzoom.addEventListener("pointerdown", (e: PointerEvent) => this._boxDown(e));

    this.linkDrag = new LinkDrag(this);

    if (this._pendingView !== undefined) {
      const v = this._pendingView;
      this._pendingView = undefined;
      this.descent = [...v.descent];
      this._passes.entered();
      this.panzoom.setTransform(v.zoom, v.pan);
    }

    this._rebuildCrumbs();
    this.setCSS();
    this.syncGraph();
  }

  /** Applies the themed canvas background; a live theme edit re-runs it. */
  setCSS() {
    super.setCSS();
    // Container's styletag targets div.containerx, which never matches the host.
    this.style.backgroundColor = this.getDefault("background-color") as string;
    if (this._crumbs !== undefined) {
      this._rebuildCrumbs();
    }
  }

  /** Points the view at a graph; graphPath is the datapath edits dispatch against. */
  setGraph(graph: Graph | undefined, graphPath: string) {
    this.rootGraph = graph;
    this.graphPath = graphPath;
    this._setDescent([]);
  }

  /**
   * Re-points the view at a fresh parse of the graph already on screen — same file, new object —
   * keeping selection, descent and pan/zoom, and reconciling frames by node id via `syncGraph`
   * rather than tearing every one down. Use `setGraph` to point at a different graph instead.
   */
  refreshGraph(graph: Graph | undefined) {
    this.rootGraph = graph;
    this._refresh();
  }

  private _walk() {
    return walkDescent(this.rootGraph, this.descent);
  }

  /** The graph on screen; undefined while a descent entry no longer resolves. */
  get currentGraph(): Graph | undefined {
    const walk = this._walk();
    if (!walk.complete) {
      return undefined;
    }
    const tail = walk.steps[walk.steps.length - 1];
    return tail !== undefined ? tail.graph : this.rootGraph;
  }

  /** The datapath of the graph on screen, descending .nodes[id].group or .nodes[id].definition per entry. */
  get currentGraphPath(): string {
    let path = this.graphPath;
    for (const entry of this.descent) {
      path += `.nodes[${JSON.stringify(entry.nodeId)}].${entry.into === "definition" ? "definition" : "group"}`;
    }
    return path;
  }

  /** What the view is showing. A descent that no longer resolves reads as the root until it is repaired. */
  currentLevel(): Level {
    return levelOf(this._walk());
  }

  /**
   * Enters a group's definition, where structural edits reach every instance. A
   * definition level being left is saved and its instances reconciled first; the
   * returned promise is that pass. From the instance level of the same node the
   * instance entry is replaced rather than nested. Refused, resolving at once, for a
   * node that is no group, is not on screen, or has no resolved definition.
   */
  enterDefinition(node: GraphNode): Promise<void> {
    if (!(node instanceof GroupNode) || node.definition === undefined) {
      return this._passes.settled();
    }
    const level = this.currentLevel();
    const replacing = level.kind === "instance" && level.node === node;
    if (!replacing && this.currentGraph?.nodeIdMap.get(node.id) !== node) {
      return this._passes.settled();
    }

    const pass = this._passes.leave();
    const next = replacing ? this.descent.slice(0, -1) : [...this.descent];
    next.push({ nodeId: node.id, into: "definition" });
    this._setDescent(next);
    return pass;
  }

  /** Shows a group instance's own subgraph, for the values it overrides; structural edits are refused there. */
  enterInstance(node: GraphNode): Promise<void> {
    if (!(node instanceof GroupNode) || this.currentGraph?.nodeIdMap.get(node.id) !== node) {
      return this._passes.settled();
    }
    const pass = this._passes.leave();
    this._setDescent([...this.descent, { nodeId: node.id, into: "instance" }]);
    return pass;
  }

  /** Leaves the level on screen for the one above it; a definition is saved and propagated on the way out. */
  exitLevel(): Promise<void> {
    return this.popTo(this.descent.length - 1);
  }

  /** Returns to depth entries of descent; popTo(0) shows the root graph. */
  popTo(depth: number): Promise<void> {
    depth = Math.min(Math.max(depth, 0), this.descent.length);
    if (depth === this.descent.length) {
      return this._passes.settled();
    }
    const pass = this._passes.leave();
    this._setDescent(this.descent.slice(0, depth));
    return pass;
  }

  /**
   * Tab's behaviour: with exactly one group selected, enters its definition; with
   * no group selected, leaves the current level. Any other selection does nothing.
   */
  enterOrExit(): Promise<void> {
    const graph = this.currentGraph;
    const groups: GroupNode[] = [];
    for (const nid of this.selection) {
      const node = graph?.nodeIdMap.get(nid);
      if (node instanceof GroupNode) {
        groups.push(node);
      }
    }
    if (groups.length === 1) {
      return this.enterDefinition(groups[0]);
    }
    if (groups.length === 0) {
      return this.exitLevel();
    }
    return this._passes.settled();
  }

  /** Replaces the descent, drops the selection, repaints and announces the level. */
  private _setDescent(descent: DescentEntry[]) {
    this.descent = descent;
    this.selection.clear();
    this.linkSelection.clear();
    this._gestures.forgetPress();
    this._passes.entered();

    // Node ids repeat across levels, and a frame's extra UI is built once, so
    // every frame is rebuilt for the level rather than reused by id.
    for (const frame of this.frames.values()) {
      frame.remove();
    }
    this.frames.clear();

    this._refresh();
    this.dispatchEvent(new CustomEvent("levelchange", { detail: this.currentLevel() }));
  }

  /**
   * Drops the descent entries that no longer resolve: undo and delete are global,
   * so the instance a level rests on can vanish while the author is inside it.
   */
  private _repairDescent(): boolean {
    const walk = this._walk();
    if (walk.complete) {
      return false;
    }
    this._setDescent(this.descent.slice(0, walk.steps.length));
    return true;
  }

  /**
   * The watch's reaction to a graph op, or its undo or redo. Inside a definition, a
   * change to its signature starts the save-and-resolve pass; at the root, a newly
   * added instance with a ref and no definition gets one resolve attempt.
   */
  private _onGraphNotified() {
    if (this._repairDescent()) {
      return;
    }
    this._passes.check();
    this.syncGraph();
  }

  getViewState(): NodeGraphViewState {
    const descent = this.descent.map((e) => ({ ...e }));
    if (this.panzoom !== undefined) {
      const t = this.panzoom.transform;
      return { pan: [t.pan[0], t.pan[1]], zoom: t.scale, descent };
    }
    return this._pendingView ?? { pan: [0, 0], zoom: 1, descent };
  }

  /** Restores a persisted view state; safe to call before init runs. */
  setViewState(state: NodeGraphViewState) {
    const descent = state.descent.map((e) => ({ ...e }));
    if (this.panzoom !== undefined) {
      this.panzoom.setTransform(state.zoom, state.pan);
      this._setDescent(descent);
    } else {
      this._pendingView = {
        pan : [state.pan[0], state.pan[1]],
        zoom: state.zoom,
        descent,
      };
      this.descent = descent;
    }
  }

  /** Reacts to a graph op — or its undo/redo — notifying the graph on screen. */
  override watchPath(): void {
    super.watchPath();
    if (this.graphPath !== "") {
      this.addPathWatch(this.currentGraphPath, { onChange: () => this._onGraphNotified() });
    }
  }

  /** A view leaving the document while inside a definition saves it on the way out. */
  override on_remove(): void {
    super.on_remove();
    const level = this.currentLevel();
    if (level.kind === "definition") {
      void this._passes.run(level);
    }
  }

  private _refresh() {
    if (this.panzoom === undefined) {
      return;
    }
    // The watched path follows graphPath and descent; the next update() rebuilds it.
    this.clearPathWatches();
    this._rebuildCrumbs();
    this.syncGraph();
  }

  private _rebuildCrumbs() {
    buildCrumbs(this, this._crumbs, this._walk());
  }

  /**
   * Reconciles frames against the graph on screen; call after any graph change. A frame is kept
   * across a reparse as long as its node's id still exists — `setNode` points it at the new
   * object, and `syncContents` rebuilds only what actually changed — so swapping in an
   * independently-parsed but value-equal graph does not tear every frame down.
   */
  syncGraph() {
    const graph = this.currentGraph;

    for (const [nid, frame] of [...this.frames]) {
      if (graph?.nodeIdMap.get(nid) === undefined) {
        frame.remove();
        this.frames.delete(nid);
      }
    }

    if (graph === undefined) {
      this._redrawLinks();
      return;
    }

    const level = this.currentLevel();
    const changed = new Set<NodeFrame<CTX>>();
    for (const node of graph.nodes) {
      const existing = this.frames.get(node.id);
      if (existing !== undefined) {
        existing.setNode(node);
        if (node instanceof GroupNode) {
          // The definition can arrive, or change, under a frame that stays.
          const sig = forwardedSignature(node);
          if (this._forwardedSigs.get(existing) !== sig) {
            this._forwardedSigs.set(existing, sig);
            existing.extraUI = {
              heightKey: `forwarded|${sig}`,
              rows     : node.definition?.exposed.length ?? 0,
            };
            existing.rebuildExtraUI();
            changed.add(existing);
          }
        }
        continue;
      }

      const frame = UIBase.createElement("nodeframe-x") as NodeFrame<CTX>;
      frame.setNode(node);
      frame.getScale = () => this.panzoom.transform.scale;
      this._gestures.attach(frame);
      frame.addEventListener("contextmenu", (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const key = propRowKey(e);
        if (key !== undefined && this.currentLevel().kind === "definition") {
          this.openPropMenu(frame, key, this._localPoint(e));
        } else {
          this._openNodeMenu(frame, this._localPoint(e));
        }
      });

      const nodePath = `${this.currentGraphPath}.nodes[${JSON.stringify(node.id)}]`;
      if (node instanceof GroupNode) {
        frame.buildExtraUI = (f, body) => {
          const root = document.createElement("div");
          root.className = "nodeeditor-forwarded";
          body.shadow.appendChild(root);
          buildForwardedUI(root, this.ctx, f.node as GroupNode, nodePath, body.inherit_packflag);
        };
        this._forwardedSigs.set(frame, forwardedSignature(node));
        frame.extraUI = {
          heightKey: `forwarded|${forwardedSignature(node)}`,
          rows     : node.definition?.exposed.length ?? 0,
        };
      } else {
        // A group instance's editable values are its forwarded rows above.
        frame.nodePath = nodePath;
      }
      if (level.kind === "definition" && isProxy(node)) {
        const dir: SocketDir = node instanceof GroupInputNode ? "in" : "out";
        frame.buildExtraUI = (_f, body) =>
          buildAddSocketRow(body, dir, {
            ctx      : this.graphContext,
            def      : level.def,
            graphPath: this.currentGraphPath,
            delegate : this.delegate,
            onChanged: () => this.syncGraph(),

            socketTypes: this.socketTypes,
          });
      }

      frame.loader = this.lazyEditors ? this._loader : undefined;
      frame.parentWidget = this.panzoom;
      this.panzoom.appendChild(frame);
      frame.ctx = this.ctx;
      frame.inherit_packflag |= this.inherit_packflag;
      frame.checkInit();
      this.frames.set(node.id, frame);
      changed.add(frame);
    }

    for (const nid of [...this.selection]) {
      if (!this.frames.has(nid)) {
        this.selection.delete(nid);
      }
    }

    for (const [nid, frame] of this.frames) {
      frame.syncPosition();
      const rebuilt = frame.syncContents();
      frame.setSelected(this.selection.has(nid));
      // the screen's own update visits the frames that stayed as they were
      if (rebuilt || changed.has(frame)) {
        changed.add(frame);
        frame.flushUpdate();
      }
    }

    if (this.lazyEditors) {
      if (changed.size <= BUILD_NOW_FRAMES) {
        this._loader.loadNow(changed);
      }
      this._loader.request();
    }
    this._redrawLinks();
  }

  connectedCallback() {
    super.connectedCallback();
    this._observeSize();
    if (this.links !== undefined) {
      // disconnecting dropped a redraw that was pending
      this._redrawLinksSoon();
    }
    if (this.lazyEditors) {
      this._loader.request();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._linksPending = false;
    this._sizeObserver?.disconnect();
    this._sizeObserver = undefined;
    this._loader.cancel();
  }

  /** Reports a view that's shown, resized or put back into the document to the loader. */
  private _observeSize() {
    // false until init
    const ready = this.isConnected && this.panzoom !== undefined;
    if (!ready || this._sizeObserver !== undefined || typeof ResizeObserver === "undefined") {
      return;
    }
    this._sizeObserver = new ResizeObserver(() => {
      if (this.lazyEditors) {
        this._loader.request();
      }
    });
    this._sizeObserver.observe(this.panzoom);
  }

  /** Builds every value editor that's still a placeholder. */
  flushEditors() {
    this._loader.loadNow(this.frames.values());
    this._redrawLinks();
  }

  /** Counts the value editors near the view that are still placeholders. */
  editorsPending(): number {
    return this._loader.pending();
  }

  /** Redraws the links after editors took the place of placeholders and may have moved sockets. */
  editorsChanged() {
    this._redrawLinks();
  }

  _applySelection() {
    for (const [nid, frame] of this.frames) {
      frame.setSelected(this.selection.has(nid));
    }
    this._redrawLinks();
  }

  /**
   * Dispatches an edit through the delegate, check first, and answers whether it
   * was performed. Resolves once the edit has been applied, so a caller may
   * repaint from the model straight after awaiting it. The level check runs here
   * as well as from the watch, so the pass starts without waiting a frame.
   */
  async _dispatch(edit: GraphEdit): Promise<boolean> {
    this.checkGraphContext();
    const verdict = this.delegate.check(this.graphContext, edit);
    if (!verdict.ok) {
      this.lastRefusal = verdict.reason;
      return false;
    }
    this.lastRefusal = undefined;
    await this.delegate.perform(this.graphContext, edit);
    this._passes.check();
    return true;
  }

  /** The pan/zoom-widget-local point of a mouse event. */
  _localPoint(e: MouseEvent): [number, number] {
    const r = this.panzoom.getBoundingClientRect();
    return [e.clientX - r.x, e.clientY - r.y];
  }

  /**
   * Adds a node of the named registered type at a graph-space point, defaulting
   * to the view's center. This is the entry point a host's own add menu calls.
   */
  async addNodeAt(typeName: string, at?: readonly [number, number] | Vector2): Promise<void> {
    if (at === undefined) {
      const r = this.panzoom.getBoundingClientRect();
      at = this.panzoom.transform.unproject([r.width * 0.5, r.height * 0.5]);
    }

    await this._dispatch({
      kind     : "addNode",
      graphPath: this.currentGraphPath,
      nodeType : typeName,
      x        : at[0],
      y        : at[1],
    });
    this.syncGraph();
  }

  /**
   * Adds an instance of an existing definition, named by ref, at a graph-space
   * point defaulting to the view's center. The root-level watch resolves it.
   */
  async addGroupAt(ref: string, at?: readonly [number, number] | Vector2): Promise<void> {
    if (at === undefined) {
      const r = this.panzoom.getBoundingClientRect();
      at = this.panzoom.transform.unproject([r.width * 0.5, r.height * 0.5]);
    }

    await this._dispatch({
      kind     : "addNode",
      graphPath: this.currentGraphPath,
      nodeType : "GroupNode",
      ref,
      x: at[0],
      y: at[1],
    });
    this.syncGraph();
  }

  /**
   * Moves the selected nodes into a new group and selects the instance left in their
   * place. The ref comes from the root graph's newGroupRef seam, or from a host
   * delegate that allocates its own; without either the edit is refused.
   */
  async groupSelected(): Promise<boolean> {
    const ids = [...this.selection];
    if (ids.length === 0) {
      this.lastRefusal = "nothing is selected";
      return false;
    }
    const done = await this._dispatch({
      kind     : "createGroup",
      graphPath: this.currentGraphPath,
      storePath: this.graphPath,
      nodeIds  : ids,
    });
    this.syncGraph();
    return done;
  }

  /** Replaces one group instance with a copy of its contents. */
  async ungroupNode(nodeId: GraphId): Promise<boolean> {
    const done = await this._dispatch({
      kind     : "ungroup",
      graphPath: this.currentGraphPath,
      nodeId,
    });
    this.syncGraph();
    return done;
  }

  /** Ungroups every selected group instance, as one undo step. */
  async ungroupSelected(): Promise<void> {
    const graph = this.currentGraph;
    const groups = [...this.selection].filter(
      (nid) => graph?.nodeIdMap.get(nid) instanceof GroupNode
    );
    if (groups.length === 0) {
      return;
    }
    if (groups.length === 1) {
      await this.ungroupNode(groups[0]);
      return;
    }
    await this.singleUndoStep(
      async () => {
        for (const nid of groups) {
          await this._dispatch({ kind: "ungroup", graphPath: this.currentGraphPath, nodeId: nid });
        }
        this.syncGraph();
      },
      "Ungroup",
      "Ungroup selected groups"
    );
  }

  /**
   * The view's key bindings, declared once so an Area shell and a host embedding
   * the bare view install the same list: Delete, Shift+D duplicate, Ctrl+G group,
   * Ctrl+Alt+G ungroup, Tab to enter the selected group or leave the level.
   */
  hotkeys(): HotKey[] {
    return [
      new HotKey("Delete", [], () => void this.deleteSelected(), "Delete"),
      new HotKey("D", ["shift"], () => void this.duplicateSelected(), "Duplicate"),
      new HotKey("G", ["ctrl"], () => void this.groupSelected(), "Create Group"),
      new HotKey("G", ["ctrl", "alt"], () => void this.ungroupSelected(), "Ungroup"),
      new HotKey("Tab", [], () => void this.enterOrExit(), "Edit Group"),
    ];
  }

  /** Opens the add-node menu at a widget-local point; a pick adds there. */
  openAddMenu(local: readonly [number, number]): Menu<CTX> {
    const onPick = (typeName: string) => {
      void this.addNodeAt(typeName, this.panzoom.transform.unproject(local));
    };
    const menu = buildAddNodeMenu(this.ctx, onPick, this.nodeItems());
    this._startMenu(menu, local, true);
    return menu;
  }

  /**
   * Starts a menu as a screen popup at a panzoom-local point, with the type
   * filter box when searchMode is set. A context without a screen (the
   * headless tests) gets the built menu back unstarted.
   */
  private _startMenu(menu: Menu<CTX>, local: readonly [number, number], searchMode = false) {
    if (this.ctx.screen === undefined) {
      return;
    }
    // Every menu here opens from a completed right-click; keeps the menu open
    // when that button releases over it.
    menu.closeOnMouseUp = false;
    const r = this.panzoom.getBoundingClientRect();
    startMenu(menu as unknown as Menu, r.x + local[0], r.y + local[1], searchMode);
  }

  // TODO: make this into a using keyword instead
  // of using a closure pattern to do RAII
  async singleUndoStep<T = any>(cb: () => T, shortLabel = "Edit", message = "Edit"): Promise<T> {
    const gate = new AsyncGateHandler<ViewGraphContext<CTX>>();
    return gate.run(this.graphContext, this.delegate, shortLabel, message, cb);
  }

  /** Deletes the selected nodes and severs the selected links. */
  async deleteSelected(): Promise<void> {
    await this.singleUndoStep(
      async () => {
        for (const ref of this.selectedLinks()) {
          await this._dispatch({ kind: "disconnect", graphPath: this.currentGraphPath, ...ref });
        }
        this.linkSelection.clear();

        for (const nid of [...this.selection]) {
          await this._dispatch({
            kind     : "deleteNode",
            graphPath: this.currentGraphPath,
            nodeId   : nid,
          });
        }
        this.syncGraph();
      },
      "Delete",
      "Delete selected nodes"
    );
  }

  async duplicateSelected(): Promise<void> {
    if (!this.currentGraph) {
      return;
    }

    await this.singleUndoStep(
      async () => {
        const graph = this.currentGraph;
        const existingNodes = new Set(Array.from(graph?.nodes ?? []).map((n) => n.id));
        const selection = Array.from(this.selection);
        this.selection.clear();

        for (const nid of selection) {
          const node = graph?.nodeIdMap.get(nid);
          if (node === undefined) {
            continue;
          }
          await this._dispatch({
            kind     : "duplicateNode",
            graphPath: this.currentGraphPath,
            nodeId   : nid,
            x        : node.pos[0] + 20,
            y        : node.pos[1] + 20,
          });
        }

        this.syncGraph();

        // select new nodes; painted immediately rather than after the checkpoint's async
        // commit round-trip resolves
        for (const node of graph?.nodes ?? []) {
          if (!existingNodes.has(node.id)) {
            this.selection.add(node.id);
          }
        }
      },
      "Duplicate",
      "Duplicate selected nodes"
    );
  }

  async replaceNode(nodeId: GraphId, newType: string): Promise<void> {
    await this._dispatch({
      kind     : "replaceNode",
      graphPath: this.currentGraphPath,
      nodeId,
      newType,
    });
    this.syncGraph();
  }

  /**
   * Repacks the graph on screen. The result commits as one arrange edit, so it leaves
   * one undo entry.
   */
  async arrangeNodes(): Promise<void> {
    const graph = this.currentGraph;
    if (graph === undefined || graph.nodes.length === 0) {
      return;
    }

    const moves = packNodes(graph, this.frames);
    await this._dispatch({ kind: "arrange", graphPath: this.currentGraphPath, moves });
    this.syncGraph();
  }

  /**
   * The menu a prop row opens inside a definition: "Expose on group" (id
   * "expose") forwards that property to every instance. Returned so a caller
   * can drive it without a screen.
   */
  openPropMenu(frame: NodeFrame<CTX>, key: NodePropName, local: [number, number]): Menu<CTX> {
    const nid = frame.node.id;
    const { name } = GraphNode.decomposePropName(key);
    const menu = createMenu(this.ctx, "", [
      {
        name    : "Expose on group",
        id      : "expose",
        tooltip : `Forward ${name} so every instance of this group shows it`,
        callback: () => void this.exposeProp(nid, key),
      },
    ]);
    this._startMenu(menu, local);
    return menu;
  }

  /** Forwards one property of a node in the definition on screen; false when refused. */
  async exposeProp(nodeId: GraphId, propKey: NodePropName): Promise<boolean> {
    return await this._dispatch({
      kind     : "exposeEntry",
      graphPath: this.currentGraphPath,
      entry    : { kind: "prop", nodeId, propKey: propKey as unknown as string },
    });
  }

  private _openNodeMenu(frame: NodeFrame<CTX>, local: [number, number]) {
    const template = nodeMenuTemplate(this, frame, () => {
      const onPick = (typeName: string) => {
        void this.replaceNode(frame.node.id, typeName);
      };
      const picker = buildAddNodeMenu(this.ctx, onPick, this.nodeItems());
      this._startMenu(picker, local, true);
    });
    if (template.length > 0) {
      this._startMenu(createMenu(this.ctx, "", template), local);
    }
  }

  /** Redraws the links in the next animation frame, once for any number of calls. */
  private _redrawLinksSoon() {
    if (this._linksPending) {
      return;
    }
    this._linksPending = true;
    requestAnimationFrame(() => {
      if (this._linksPending) {
        this._redrawLinks();
      }
    });
  }

  _redrawLinks() {
    this._linksPending = false;
    if (this.links === undefined) {
      return;
    }
    if (this.lazyEditors) {
      this._loader.cull();
    }

    const links = layoutLinks(this);

    // A link the graph no longer holds drops out of the selection with it.
    const live = new Set(links.map((l) => linkKey(l.ref)));
    for (const key of [...this.linkSelection]) {
      if (!live.has(key)) {
        this.linkSelection.delete(key);
      }
    }

    this._linkRefs = links;

    const r = this.panzoom.getBoundingClientRect();
    const dpi = UIBase.getDPI();
    this.links.resize(Math.max(r.width, 1), Math.max(r.height, 1), dpi);
    this.links.drawLinks(
      links.map((l) => l.seg),
      dpi
    );
  }

  /** The link nearest to a widget-local point, within LINK_PICK_PX. */
  private _pickLink(local: readonly [number, number]): LinkRef | undefined {
    return pickLink(this._linkRefs, local);
  }

  /** Selects one link; shift toggles it and keeps whatever else is selected. */
  selectLink(ref: LinkRef, additive = false) {
    const key = linkKey(ref);
    if (additive) {
      if (this.linkSelection.has(key)) {
        this.linkSelection.delete(key);
      } else {
        this.linkSelection.add(key);
      }
    } else {
      this.selection.clear();
      this.linkSelection.clear();
      this.linkSelection.add(key);
    }
    this._applySelection();
  }

  /** The selected links, resolved against the links currently on screen. */
  selectedLinks(): LinkRef[] {
    return this._linkRefs.filter((l) => this.linkSelection.has(linkKey(l.ref))).map((l) => l.ref);
  }

  private _boxDown(e: PointerEvent) {
    // Frames stop propagation of their own presses, and the pan gesture
    // preventDefaults before this listener runs, so what arrives here is a
    // press on empty canvas.
    if (e.button !== 0 || e.defaultPrevented) {
      return;
    }

    // The link canvas is an underlay taking no pointer events, so the press
    // that lands on a link arrives here rather than on the curve.
    const hit = this._pickLink(this._localPoint(e));
    if (hit !== undefined) {
      e.preventDefault();
      this.selectLink(hit, e.shiftKey);
      return;
    }

    this.ctx.toolstack.execTool(this.ctx, new BoxSelectModalOp(), e, {
      handler: new BoxSelectModalHandler(this, e),
    });
  }

  /** Clears the node and link selection and repaints. */
  clearSelection() {
    this.selection.clear();
    this.linkSelection.clear();
    this._applySelection();
  }

  /**
   * Selects the frames whose rects intersect the graph-space box from min to
   * max; additive keeps the current selection.
   */
  boxSelect(min: readonly [number, number], max: readonly [number, number], additive: boolean) {
    if (!additive) {
      this.selection.clear();
      this.linkSelection.clear();
    }
    for (const [nid, frame] of this.frames) {
      const fr = frame.rect();
      if (fr.x < max[0] && fr.x + fr.width > min[0] && fr.y < max[1] && fr.y + fr.height > min[1]) {
        this.selection.add(nid);
      }
    }
    this._applySelection();
  }
}
UIBase.internalRegister(NodeGraphView);
