import { Operation } from "./Operation";
import {
  captureSelectionTracker,
  resolveSelectedTopLists,
} from "./selectionTargets";

import { List, Root, recalculateNumericBullets } from "../root";

function isCompletedOrCancelled(item: List): boolean {
  return /^\[[xX-]\][ \t]/.test(item.getRawCheckboxPrefix());
}

function needsSinking(children: List[]): boolean {
  let seenCompleted = false;
  for (const child of children) {
    if (isCompletedOrCancelled(child)) {
      seenCompleted = true;
    } else if (seenCompleted) {
      return true;
    }
  }
  return false;
}

export class SinkCompletedItems implements Operation {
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

    let container: List | null = null;
    if (targets.length === 1 && needsSinking(targets[0].getChildren())) {
      container = targets[0];
    } else {
      const parent = targets[0].getParent();
      if (
        parent &&
        targets.every((t) => t.getParent() === parent) &&
        needsSinking(parent.getChildren())
      ) {
        container = parent;
      }
    }

    if (!container) {
      return;
    }

    const tracker = captureSelectionTracker(root, targets);
    const children = container.getChildren();
    const active: List[] = [];
    const completed: List[] = [];

    for (const child of children) {
      if (isCompletedOrCancelled(child)) {
        completed.push(child);
      } else {
        active.push(child);
      }
    }

    for (const child of children) {
      container.removeChild(child);
    }
    for (const child of [...active, ...completed]) {
      container.addAfterAll(child);
    }

    this.updated = true;
    tracker.restore();
    recalculateNumericBullets(root);
  }
}
