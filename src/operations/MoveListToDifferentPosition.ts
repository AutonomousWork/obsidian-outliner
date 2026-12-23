import { Operation } from "./Operation";
import {
  captureSelectionTracker,
  isSameOrDescendant,
} from "./selectionTargets";

import { List, Root, recalculateNumericBullets } from "../root";

interface CursorAnchor {
  cursorList: List;
  lineDiff: number;
  chDiff: number;
}

export class MoveListToDifferentPosition implements Operation {
  private stopPropagation = false;
  private updated = false;
  private listsToMove: List[];

  constructor(
    private root: Root,
    listsToMoveInput: List | List[],
    private placeToMove: List,
    private whereToMove: "before" | "after" | "inside",
    private defaultIndentChars: string,
  ) {
    this.listsToMove = Array.isArray(listsToMoveInput)
      ? listsToMoveInput
      : [listsToMoveInput];
  }

  shouldStopPropagation() {
    return this.stopPropagation;
  }

  shouldUpdate() {
    return this.updated;
  }

  perform() {
    if (
      this.listsToMove.length === 0 ||
      this.listsToMove.some((item) =>
        isSameOrDescendant(this.placeToMove, item),
      )
    ) {
      return;
    }

    this.stopPropagation = true;
    this.updated = true;

    if (this.listsToMove.length > 1 && !this.root.hasSingleCursor()) {
      const tracker = captureSelectionTracker(this.root, this.listsToMove);
      this.moveLists();
      this.changeIndent();
      tracker.restore();
      recalculateNumericBullets(this.root);
      return;
    }

    const cursorAnchor = this.calculateCursorAnchor();
    this.moveLists();
    this.changeIndent();
    this.restoreCursor(cursorAnchor);
    recalculateNumericBullets(this.root);
  }

  private calculateCursorAnchor(): CursorAnchor {
    const cursorLine = this.root.getCursor().line;
    const firstMoved = this.listsToMove[0];
    const lastMoved = this.listsToMove[this.listsToMove.length - 1];

    const lines = [
      firstMoved.getFirstLineContentStart().line,
      lastMoved.getLastLineContentEnd().line,
      this.placeToMove.getFirstLineContentStart().line,
      this.placeToMove.getLastLineContentEnd().line,
    ];
    const listStartLine = Math.min(...lines);
    const listEndLine = Math.max(...lines);

    if (cursorLine < listStartLine || cursorLine > listEndLine) {
      return null;
    }

    const cursor = this.root.getCursor();
    const cursorList = this.root.getListUnderLine(cursor.line);
    const cursorListStart = cursorList.getFirstLineContentStart();
    const lineDiff = cursor.line - cursorListStart.line;
    const chDiff = cursor.ch - cursorListStart.ch;

    return { cursorList, lineDiff, chDiff };
  }

  private moveLists() {
    switch (this.whereToMove) {
      case "before":
        for (const item of this.listsToMove) {
          item.getParent().removeChild(item);
          this.placeToMove.getParent().addBefore(this.placeToMove, item);
        }
        break;

      case "after": {
        let anchor = this.placeToMove;
        for (const item of this.listsToMove) {
          item.getParent().removeChild(item);
          this.placeToMove.getParent().addAfter(anchor, item);
          anchor = item;
        }
        break;
      }

      case "inside":
        for (let i = this.listsToMove.length - 1; i >= 0; i--) {
          const item = this.listsToMove[i];
          item.getParent().removeChild(item);
          this.placeToMove.addBeforeAll(item);
        }
        break;
    }
  }

  private changeIndent() {
    const newIndent =
      this.whereToMove === "inside"
        ? this.placeToMove.getFirstLineIndent() + this.defaultIndentChars
        : this.placeToMove.getFirstLineIndent();
    for (const item of this.listsToMove) {
      const oldIndent = item.getFirstLineIndent();
      item.unindentContent(0, oldIndent.length);
      item.indentContent(0, newIndent);
    }
  }

  private restoreCursor(cursorAnchor: CursorAnchor) {
    if (cursorAnchor) {
      const cursorListStart =
        cursorAnchor.cursorList.getFirstLineContentStart();

      this.root.replaceCursor({
        line: cursorListStart.line + cursorAnchor.lineDiff,
        ch: cursorListStart.ch + cursorAnchor.chDiff,
      });
    } else {
      const lastMoved = this.listsToMove[this.listsToMove.length - 1];
      this.root.replaceCursor(lastMoved.getLastLineContentEnd());
    }
  }
}
