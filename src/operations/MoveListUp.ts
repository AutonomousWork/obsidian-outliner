import { Operation } from "./Operation";
import {
  captureSelectionTracker,
  resolveSelectedSiblingLists,
} from "./selectionTargets";

import { Root, recalculateNumericBullets } from "../root";

export class MoveListUp implements Operation {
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
    const parent = first.getParent();
    const grandParent = parent.getParent();
    const prev = parent.getPrevSiblingOf(first);

    const tracker = captureSelectionTracker(root, targets);

    if (!prev && grandParent) {
      const newParent = grandParent.getPrevSiblingOf(parent);

      if (newParent) {
        const existingLastIndent = newParent
          .getChildren()
          .last()
          ?.getFirstLineIndent();

        this.updated = true;
        for (const list of targets) {
          const oldIndent = list.getFirstLineIndent();
          const newIndent =
            existingLastIndent ??
            newParent.getFirstLineIndent() +
              oldIndent.slice(parent.getFirstLineIndent().length);

          parent.removeChild(list);
          newParent.addAfterAll(list);
          list.unindentContent(0, oldIndent.length);
          list.indentContent(0, newIndent);
        }
      }
    } else if (prev) {
      this.updated = true;
      for (const list of targets) {
        parent.removeChild(list);
        parent.addBefore(prev, list);
      }
    }

    if (!this.updated) {
      return;
    }

    tracker.restore();
    recalculateNumericBullets(root);
  }
}
