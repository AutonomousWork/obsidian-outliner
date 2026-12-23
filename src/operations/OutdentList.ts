import { Operation } from "./Operation";
import {
  captureSelectionTracker,
  resolveSelectedTopLists,
} from "./selectionTargets";

import { List, Root, recalculateNumericBullets } from "../root";

export class OutdentList implements Operation {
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
    const targets = resolveSelectedTopLists(root);
    if (!targets) {
      return;
    }

    this.stopPropagation = true;

    if (!targets.every((list) => Boolean(list.getParent()?.getParent()))) {
      return;
    }

    const tracker = captureSelectionTracker(root, targets);
    this.updated = true;

    const insertAnchorByParent = new Map<List, List>();
    for (const list of targets) {
      const parent = list.getParent();
      const grandParent = parent.getParent();
      const indentRmFrom = parent.getFirstLineIndent().length;
      const indentRmTill = list.getFirstLineIndent().length;
      const anchor = insertAnchorByParent.get(parent) ?? parent;

      parent.removeChild(list);
      grandParent.addAfter(anchor, list);
      insertAnchorByParent.set(parent, list);
      list.unindentContent(indentRmFrom, indentRmTill);
    }

    tracker.restore();
    recalculateNumericBullets(root);
  }
}
