import { List, Position, Root, cmpPos, maxPos, minPos } from "../root";

export interface TrackedSelection {
  restore(): void;
}

function isDescendantOf(candidate: List, potentialAncestor: List): boolean {
  let current = candidate.getParent();
  while (current) {
    if (current === potentialAncestor) {
      return true;
    }
    current = current.getParent();
  }
  return false;
}

export function isSameOrDescendant(candidate: List, ancestor: List): boolean {
  return candidate === ancestor || isDescendantOf(candidate, ancestor);
}

export function resolveSelectedTopLists(root: Root): List[] | null {
  if (!root.hasSingleSelection()) {
    return null;
  }

  if (root.hasSingleCursor()) {
    const underCursor = root.getListUnderCursor();
    return underCursor ? [underCursor] : null;
  }

  const selection = root.getSelection();
  const from = minPos(selection.anchor, selection.head);
  const to = maxPos(selection.anchor, selection.head);
  const [rootStart, rootEnd] = root.getContentRange();

  const endsAtLineAfterRoot = to.line === rootEnd.line + 1 && to.ch === 0;
  if (
    cmpPos(from, rootStart) < 0 ||
    (!endsAtLineAfterRoot && cmpPos(to, rootEnd) > 0)
  ) {
    return null;
  }

  const lastSelectedLine =
    to.ch === 0 && to.line > from.line ? to.line - 1 : to.line;
  if (lastSelectedLine < from.line || lastSelectedLine > rootEnd.line) {
    return null;
  }

  const touched: List[] = [];
  const visit = (lists: List[]) => {
    for (const item of lists) {
      const range = root.getContentLinesRangeOf(item);
      if (range && range[1] >= from.line && range[0] <= lastSelectedLine) {
        touched.push(item);
      }
      visit(item.getChildren());
    }
  };
  visit(root.getChildren());

  if (touched.length === 0) {
    return null;
  }

  const topLists = touched.filter(
    (item) => !touched.some((other) => isDescendantOf(item, other)),
  );

  return topLists.length > 0 ? topLists : null;
}

export function resolveSelectedSiblingLists(root: Root): List[] | null {
  const topLists = resolveSelectedTopLists(root);
  if (!topLists || topLists.length === 0) {
    return null;
  }

  const parent = topLists[0].getParent();
  if (!parent || !topLists.every((item) => item.getParent() === parent)) {
    return null;
  }

  const siblings = parent.getChildren();
  const firstIndex = siblings.indexOf(topLists[0]);
  if (firstIndex < 0) {
    return null;
  }

  for (let i = 0; i < topLists.length; i++) {
    if (siblings[firstIndex + i] !== topLists[i]) {
      return null;
    }
  }

  return topLists;
}

function getLastDescendantOrSelf(list: List): List {
  let current = list;
  while (!current.isEmpty()) {
    const children = current.getChildren();
    current = children[children.length - 1];
  }
  return current;
}

interface EndpointAnchor {
  owner: List;
  lineOffset: number;
  offsetFromIndent: number;
}

function captureEndpoint(root: Root, pos: Position): EndpointAnchor | null {
  const owner = root.getListUnderLine(pos.line);
  if (!owner) {
    return null;
  }
  const range = root.getContentLinesRangeOf(owner);
  if (!range) {
    return null;
  }
  const lineOffset = pos.line - range[0];
  const indentLen =
    lineOffset === 0
      ? owner.getFirstLineIndent().length
      : (owner.getNotesIndent()?.length ?? 0);

  return {
    owner,
    lineOffset,
    offsetFromIndent: pos.ch - indentLen,
  };
}

function resolveEndpoint(root: Root, anchor: EndpointAnchor): Position | null {
  const range = root.getContentLinesRangeOf(anchor.owner);
  if (!range) {
    return null;
  }
  const indentLen =
    anchor.lineOffset === 0
      ? anchor.owner.getFirstLineIndent().length
      : (anchor.owner.getNotesIndent()?.length ?? 0);

  return {
    line: range[0] + anchor.lineOffset,
    ch: Math.max(0, indentLen + anchor.offsetFromIndent),
  };
}

export function captureSelectionTracker(
  root: Root,
  targets: List[],
): TrackedSelection {
  const selection = root.getSelection();
  const isSingleCursor = root.hasSingleCursor();
  const isForward = cmpPos(selection.anchor, selection.head) <= 0;
  const rawFrom = isForward ? selection.anchor : selection.head;
  let rawTo = isForward ? selection.head : selection.anchor;

  if (!isSingleCursor && rawTo.ch === 0 && rawTo.line > rawFrom.line) {
    const lastLeaf = getLastDescendantOrSelf(targets[targets.length - 1]);
    rawTo = lastLeaf.getLastLineContentEnd();
  }

  const fromAnchor = captureEndpoint(root, rawFrom);
  const toAnchor = isSingleCursor ? fromAnchor : captureEndpoint(root, rawTo);

  return {
    restore() {
      if (!fromAnchor || !toAnchor) {
        return;
      }
      const nextFrom = resolveEndpoint(root, fromAnchor);
      const nextTo = isSingleCursor
        ? nextFrom
        : resolveEndpoint(root, toAnchor);
      if (!nextFrom || !nextTo) {
        return;
      }
      if (isSingleCursor) {
        root.replaceCursor(nextFrom);
      } else if (isForward) {
        root.replaceSelections([{ anchor: nextFrom, head: nextTo }]);
      } else {
        root.replaceSelections([{ anchor: nextTo, head: nextFrom }]);
      }
    },
  };
}
