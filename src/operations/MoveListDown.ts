import { Operation } from "./Operation";
import {
  captureSelectionTracker,
  resolveSelectedSiblingLists,
} from "./selectionTargets";

import { Root, recalculateNumericBullets } from "../root";

export class MoveListDown implements Operation {
  private stopPropagation = false;
  private updated = false;

  constructor(private root: Root) {}

  shouldStopPropagation() {
    return this.stopPropagation;
  }

  shouldUpdate() {
    return this.updated;
  }

  perform() {
    const { root } = this;
    const targets = resolveSelectedSiblingLists(root);
    if (!targets) {
      return;
    }

    this.stopPropagation = true;

    const first = targets[0];
    const last = targets[targets.length - 1];
    const parent = first.getParent();
    const grandParent = parent.getParent();
    const next = parent.getNextSiblingOf(last);

    const tracker = captureSelectionTracker(root, targets);

    if (!next && grandParent) {
      const newParent = grandParent.getNextSiblingOf(parent);

      if (newParent) {
        const existingFirstIndent = newParent
          .getChildren()[0]
          ?.getFirstLineIndent();

        this.updated = true;
        for (let i = targets.length - 1; i >= 0; i--) {
          const list = targets[i];
          const oldIndent = list.getFirstLineIndent();
          const newIndent =
            existingFirstIndent ??
            newParent.getFirstLineIndent() +
              oldIndent.slice(parent.getFirstLineIndent().length);

          parent.removeChild(list);
          newParent.addBeforeAll(list);
          list.unindentContent(0, oldIndent.length);
          list.indentContent(0, newIndent);
        }
      }
    } else if (next) {
      this.updated = true;
      for (let i = targets.length - 1; i >= 0; i--) {
        const list = targets[i];
        parent.removeChild(list);
        parent.addAfter(next, list);
      }
    }

    if (!this.updated) {
      return;
    }

    tracker.restore();
    recalculateNumericBullets(root);
  }
}
