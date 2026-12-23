import { Operation } from "./Operation";
import {
  captureSelectionTracker,
  resolveSelectedTopLists,
} from "./selectionTargets";

import { List, Root, recalculateNumericBullets } from "../root";

export class IndentList implements Operation {
  private stopPropagation = false;
  private updated = false;

  constructor(
    private root: Root,
    private defaultIndentChars: string,
  ) {}

  shouldStopPropagation() {
    return this.stopPropagation;
  }

  shouldUpdate() {
    return this.updated;
  }

  private computeIndentChars(list: List, prev: List): string {
    const parent = list.getParent();
    let indentChars = "";

    if (!prev.isEmpty()) {
      indentChars = prev
        .getChildren()[0]
        .getFirstLineIndent()
        .slice(prev.getFirstLineIndent().length);
    }

    if (indentChars === "" && parent.getParent()) {
      indentChars = list
        .getFirstLineIndent()
        .slice(parent.getFirstLineIndent().length);
    }

    if (indentChars === "" && !list.isEmpty()) {
      indentChars = list
        .getChildren()[0]
        .getFirstLineIndent()
        .slice(list.getFirstLineIndent().length);
    }

    if (indentChars === "") {
      indentChars = this.defaultIndentChars;
    }

    return indentChars;
  }

  perform() {
    const { root } = this;
    const targets = resolveSelectedTopLists(root);
    if (!targets) {
      return;
    }

    this.stopPropagation = true;

    // Verify every distinct parent group in the selection can indent under a previous sibling
    const seenParents = new Set<List>();
    for (const item of targets) {
      const parent = item.getParent();
      if (!parent) {
        return;
      }
      if (!seenParents.has(parent)) {
        seenParents.add(parent);
        if (!parent.getPrevSiblingOf(item)) {
          return;
        }
      }
    }

    const tracker = captureSelectionTracker(root, targets);
    this.updated = true;

    for (const list of targets) {
      const parent = list.getParent();
      const prev = parent.getPrevSiblingOf(list);
      const indentPos = list.getFirstLineIndent().length;
      const indentChars = this.computeIndentChars(list, prev);

      parent.removeChild(list);
      prev.addAfterAll(list);
      list.indentContent(indentPos, indentChars);
    }

    tracker.restore();
    recalculateNumericBullets(root);
  }
}
