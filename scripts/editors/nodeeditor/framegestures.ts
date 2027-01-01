import type { IContextBase } from "../../core/context_base";
import type { GraphId, SocketDir } from "../../graph/graph_types";
import { GroupNode } from "../../graph/group";
import type { GraphEdit, NodeMove } from "./delegate";
import {
  LinkDragModalHandler,
  LinkDragModalOp,
  NodeMoveModalHandler,
  NodeMoveModalOp,
} from "./gesture_ops";
import type { FrameMove, NodeFrame } from "./nodeframe";
import type { NodeGraphView } from "./nodegraphview";

/** Two title-bar presses on one frame within this window enter the group. */
export const DOUBLE_PRESS_MS = 350;

/** What a press on a node frame does in its view: select, move, enter a group or start a link. */
export class FrameGestures<CTX extends IContextBase = IContextBase> {
  /** A selection change a press on an already-selected node put off, in case
   *  the press turns into a drag; a click without a drag applies it. */
  private pendingSelect: { id: GraphId; shift: boolean } | undefined = undefined;

  /** The last title-bar click, for the double press that enters a group. */
  private lastPress: { id: GraphId; at: number } | undefined = undefined;

  constructor(private readonly view: NodeGraphView<CTX>) {}

  /** Routes a frame's presses and drags here. */
  attach(frame: NodeFrame<CTX>): void {
    const { view } = this;
    frame.onSelect = (f, e) => this.select(f, e);
    frame.onMoveStart = (f, e) =>
      view.ctx.toolstack.execTool(view.ctx, new NodeMoveModalOp(), e, {
        handler: new NodeMoveModalHandler(this.dragSet(f, e.shiftKey), e, view),
      });
    frame.onMoveClick = (f) => this.click(f);
    frame.onMovePreview = (fs) => this.previewMove(fs);
    frame.onMoveCommit = (moves) => this.commitMove(moves);
    frame.onSocketDown = (f, key, dir, e) => this.socketDown(f, key, dir, e);
  }

  /** Forgets the last title-bar click, so that it can't be half of a double press. */
  forgetPress(): void {
    this.lastPress = undefined;
  }

  /**
   * Selects on press. A press on an already-selected node leaves the selection
   * alone so a drag can move the whole group, and leaves what the press would
   * otherwise have done to `click`.
   */
  private select(frame: NodeFrame<CTX>, e: PointerEvent) {
    const id = frame.node.id;
    this.pendingSelect = undefined;

    if (this.view.selection.has(id)) {
      this.pendingSelect = { id, shift: e.shiftKey };
      return;
    }

    if (!e.shiftKey) {
      this.view.selection.clear();
      this.view.linkSelection.clear();
    }
    this.view.selection.add(id);
    this.view._applySelection();
  }

  /**
   * A press that released without moving. Two on one frame's title bar within
   * DOUBLE_PRESS_MS enter the group; otherwise it applies the selection change
   * `select` deferred for a press on an already-selected node.
   */
  private click(frame: NodeFrame<CTX>) {
    const pending = this.pendingSelect;
    this.pendingSelect = undefined;

    const now = Date.now();
    const last = this.lastPress;
    this.lastPress = frame.headerPressed ? { id: frame.node.id, at: now } : undefined;
    if (
      last?.id === frame.node.id &&
      now - last.at <= DOUBLE_PRESS_MS &&
      frame.headerPressed &&
      frame.node instanceof GroupNode
    ) {
      this.lastPress = undefined;
      void this.view.enterDefinition(frame.node);
      return;
    }

    if (pending?.id !== frame.node.id) {
      return;
    }

    if (pending.shift) {
      this.view.selection.delete(pending.id);
    } else {
      this.view.selection.clear();
      this.view.linkSelection.clear();
      this.view.selection.add(pending.id);
    }
    this.view._applySelection();
  }

  /** The frames a drag led by lead moves; shift takes the rest of the selection. */
  private dragSet(lead: NodeFrame<CTX>, withSelection: boolean): NodeFrame<CTX>[] {
    const frames = [lead];
    if (!withSelection) {
      return frames;
    }
    for (const [nid, frame] of this.view.frames) {
      if (frame !== lead && this.view.selection.has(nid)) {
        frames.push(frame);
      }
    }
    return frames;
  }

  private moveEdit(frame: NodeFrame<CTX>, x: number, y: number): GraphEdit {
    return {
      kind     : "moveNode",
      graphPath: this.view.currentGraphPath,
      nodeId   : frame.node.id,
      x,
      y,
    };
  }

  private previewMove(frames: readonly NodeFrame<CTX>[]) {
    for (const frame of frames) {
      const pos = frame.previewPos ?? frame.node.pos;
      const verdict = this.view.delegate.check(
        this.view.graphContext,
        this.moveEdit(frame, pos[0], pos[1])
      );
      frame.style.opacity = verdict.ok ? "" : "0.5";
    }
    this.view._redrawLinks();
  }

  /** Commits a finished drag; a group move goes as one moveNodes edit, so the
   *  gesture leaves a single undo entry. */
  private async commitMove(moves: readonly FrameMove<CTX>[]): Promise<void> {
    for (const move of moves) {
      move.frame.style.opacity = "";
    }

    if (moves.length === 1) {
      const edit = this.moveEdit(moves[0].frame, moves[0].x, moves[0].y);
      await this.view._dispatch(edit);
    } else if (moves.length > 1) {
      const accepted: NodeMove[] = [];
      for (const move of moves) {
        if (
          this.view.delegate.check(
            this.view.graphContext,
            this.moveEdit(move.frame, move.x, move.y)
          ).ok
        ) {
          accepted.push({ nodeId: move.frame.node.id, x: move.x, y: move.y });
        }
      }
      if (accepted.length > 0) {
        await this.view._dispatch({
          kind     : "moveNodes",
          graphPath: this.view.currentGraphPath,
          moves    : accepted,
        });
      }
    }

    // A refused drop snaps back here: the frame re-reads node.pos, which perform never changed.
    this.view.syncGraph();
  }

  private socketDown(frame: NodeFrame<CTX>, key: string, dir: SocketDir, e: PointerEvent) {
    if (!this.view.linkDrag.begin(frame, key, dir)) {
      return;
    }

    this.view.linkDrag.update(this.view._localPoint(e));
    this.view.ctx.toolstack.execTool(this.view.ctx, new LinkDragModalOp(), e, {
      handler: new LinkDragModalHandler(this.view, e),
    });
  }
}
