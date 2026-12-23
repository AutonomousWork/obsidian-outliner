import { Operation } from "./Operation";
import { resolveSelectedTopLists } from "./selectionTargets";

import {
  List,
  Position,
  Root,
  cmpPos,
  recalculateNumericBullets,
} from "../root";

type ListKind = "bullet" | "numbered" | "task";

function detectKind(item: List): ListKind {
  if (item.getRawCheckboxPrefix().length > 0) {
    return "task";
  }
  if (/^\d+\.$/.test(item.getBullet())) {
    return "numbered";
  }
  return "bullet";
}

function nextKind(kind: ListKind): ListKind {
  switch (kind) {
    case "bullet":
      return "numbered";
    case "numbered":
      return "task";
    case "task":
      return "bullet";
  }
}

interface TextEndpointAnchor {
  owner: List;
  lineOffset: number;
  textOffset: number;
}

function captureTextEndpoint(
  root: Root,
  pos: Position,
): TextEndpointAnchor | null {
  const owner = root.getListUnderLine(pos.line);
  if (!owner) {
    return null;
  }
  const range = root.getContentLinesRangeOf(owner);
  if (!range) {
    return null;
  }
  const lineOffset = pos.line - range[0];
  const prefixLen =
    lineOffset === 0
      ? owner.getFirstLineIndent().length +
        owner.getBullet().length +
        owner.getSpaceAfterBullet().length +
        owner.getRawCheckboxPrefix().length
      : (owner.getNotesIndent()?.length ?? 0);

  return {
    owner,
    lineOffset,
    textOffset: pos.ch - prefixLen,
  };
}

function resolveTextEndpoint(
  root: Root,
  anchor: TextEndpointAnchor,
): Position | null {
  const range = root.getContentLinesRangeOf(anchor.owner);
  if (!range) {
    return null;
  }
  const prefixLen =
    anchor.lineOffset === 0
      ? anchor.owner.getFirstLineIndent().length +
        anchor.owner.getBullet().length +
        anchor.owner.getSpaceAfterBullet().length +
        anchor.owner.getRawCheckboxPrefix().length
      : (anchor.owner.getNotesIndent()?.length ?? 0);

  const minAllowedCh =
    anchor.lineOffset === 0 ? anchor.owner.getFirstLineIndent().length : 0;

  return {
    line: range[0] + anchor.lineOffset,
    ch: Math.max(minAllowedCh, prefixLen + anchor.textOffset),
  };
}

export class CycleListType implements Operation {
  private stopPropagation = false;
  private updated = false;

  constructor(
    private root: Root,
    private stickCursorOutOfCheckbox: boolean,
  ) {}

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

    const selection = root.getSelection();
    const isSingleCursor = root.hasSingleCursor();
    const isForward = cmpPos(selection.anchor, selection.head) <= 0;
    const rawFrom = isForward ? selection.anchor : selection.head;
    const rawTo = isForward ? selection.head : selection.anchor;

    const fromAnchor = captureTextEndpoint(root, rawFrom);
    const toAnchor = isSingleCursor
      ? fromAnchor
      : rawTo.ch === 0 && rawTo.line > rawFrom.line
        ? captureTextEndpoint(
            root,
            targets[targets.length - 1].getContentEndIncludingChildren(),
          )
        : captureTextEndpoint(root, rawTo);

    const targetKind = nextKind(detectKind(targets[0]));

    for (const item of targets) {
      const currentBullet = item.getBullet();
      const unorderedBullet = /^[-*+]$/.test(currentBullet)
        ? currentBullet
        : "-";

      if (targetKind === "numbered") {
        item.replateBullet("1.");
        item.setCheckboxPrefix("", this.stickCursorOutOfCheckbox);
      } else if (targetKind === "task") {
        item.replateBullet(unorderedBullet);
        if (item.getRawCheckboxPrefix().length === 0) {
          item.setCheckboxPrefix("[ ] ", this.stickCursorOutOfCheckbox);
        }
      } else {
        item.replateBullet(unorderedBullet);
        item.setCheckboxPrefix("", this.stickCursorOutOfCheckbox);
      }
    }

    this.updated = true;

    if (fromAnchor && toAnchor) {
      const nextFrom = resolveTextEndpoint(root, fromAnchor);
      const nextTo = isSingleCursor
        ? nextFrom
        : resolveTextEndpoint(root, toAnchor);
      if (nextFrom && nextTo) {
        if (isSingleCursor) {
          root.replaceCursor(nextFrom);
        } else if (isForward) {
          root.replaceSelections([{ anchor: nextFrom, head: nextTo }]);
        } else {
          root.replaceSelections([{ anchor: nextTo, head: nextFrom }]);
        }
      }
    }

    recalculateNumericBullets(root);
  }
}
