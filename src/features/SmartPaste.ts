import { Plugin } from "obsidian";

import { EditorView } from "@codemirror/view";

import { Feature } from "./Feature";

import { MyEditor, getEditorFromState } from "../editor";
import { Operation } from "../operations/Operation";
import {
  Root,
  cmpPos,
  maxPos,
  minPos,
  recalculateNumericBullets,
} from "../root";
import { ObsidianSettings } from "../services/ObsidianSettings";
import { OperationPerformer } from "../services/OperationPerformer";
import { Parser } from "../services/Parser";
import { Settings } from "../services/Settings";
import { isEmptyLineOrEmptyCheckbox } from "../utils/isEmptyLineOrEmptyCheckbox";

const LIST_ITEM_RE = /^([ \t]*)([-*+]|\d+\.)([ \t])(.*)$/;

interface ParsedClipboardList {
  kind: "full-list" | "headless-subtree";
  headText?: string;
  listLines: string[];
}

function measureIndentWidth(indent: string): number {
  let width = 0;
  for (const ch of indent) {
    width += ch === "\t" ? 4 : 1;
  }
  return width;
}

function isValidListContinuationSeq(lines: string[]): boolean {
  if (lines.length === 0 || !LIST_ITEM_RE.test(lines[0])) {
    return false;
  }
  let lastItemWidth = measureIndentWidth(LIST_ITEM_RE.exec(lines[0])[1]);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().length === 0) {
      return false;
    }
    const itemMatch = LIST_ITEM_RE.exec(line);
    if (itemMatch) {
      lastItemWidth = measureIndentWidth(itemMatch[1]);
      continue;
    }
    const leading = line.match(/^[ \t]+/);
    if (!leading || measureIndentWidth(leading[0]) <= lastItemWidth) {
      return false;
    }
  }
  return true;
}

function parseClipboardList(rawText: string): ParsedClipboardList | null {
  if (!rawText) {
    return null;
  }
  const normalized = rawText.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  if (lines.length === 0) {
    return null;
  }

  if (isValidListContinuationSeq(lines)) {
    return { kind: "full-list", listLines: lines };
  }

  if (
    lines.length >= 2 &&
    lines[0].trim().length > 0 &&
    !/^(?:#{1,6}\s|```)/.test(lines[0].trim())
  ) {
    const secondMatch = LIST_ITEM_RE.exec(lines[1]);
    if (
      secondMatch &&
      secondMatch[1].length > 0 &&
      isValidListContinuationSeq(lines.slice(1))
    ) {
      return {
        kind: "headless-subtree",
        headText: lines[0],
        listLines: lines.slice(1),
      };
    }
  }

  return null;
}

function rebaseListLines(
  lines: string[],
  baseIndent: string,
  unitIndent: string,
): string[] {
  const itemWidths: number[] = [];
  for (const line of lines) {
    const m = LIST_ITEM_RE.exec(line);
    if (m) {
      itemWidths.push(measureIndentWidth(m[1]));
    }
  }
  const minWidth = Math.min(...itemWidths);
  const stack: number[] = [minWidth];
  let currentDepth = 0;
  let currentMarkerPad = "  ";
  const out: string[] = [];

  for (const line of lines) {
    const itemMatch = LIST_ITEM_RE.exec(line);
    if (itemMatch) {
      const [, rawIndent, marker, spaceAfter, rest] = itemMatch;
      const width = measureIndentWidth(rawIndent);
      if (width > stack[stack.length - 1]) {
        stack.push(width);
      } else {
        while (stack.length > 1 && stack[stack.length - 1] > width) {
          stack.pop();
        }
      }
      currentDepth = stack.length - 1;
      currentMarkerPad = " ".repeat(marker.length + spaceAfter.length);
      out.push(
        `${baseIndent}${unitIndent.repeat(currentDepth)}${marker}${spaceAfter}${rest}`,
      );
    } else {
      const trimmedNote = line.replace(/^[ \t]+/, "");
      out.push(
        `${baseIndent}${unitIndent.repeat(currentDepth)}${currentMarkerPad}${trimmedNote}`,
      );
    }
  }

  return out;
}

function isInsideFencedCodeBlock(
  editor: MyEditor,
  line: number,
  ch: number,
): boolean {
  let fences = 0;
  for (let i = 0; i <= line; i++) {
    const text =
      i === line ? editor.getLine(i).slice(0, ch) : editor.getLine(i);
    const matches = text.match(/```/g);
    if (matches) {
      fences += matches.length;
    }
  }
  return fences % 2 === 1;
}

function detectUnitIndent(root: Root, fallback: string): string {
  const visit = (items: ReturnType<Root["getChildren"]>): string | null => {
    for (const item of items) {
      const children = item.getChildren();
      if (children.length > 0) {
        const diff = children[0]
          .getFirstLineIndent()
          .slice(item.getFirstLineIndent().length);
        if (diff.length > 0) {
          return diff;
        }
      }
      const nested = visit(children);
      if (nested) {
        return nested;
      }
    }
    return null;
  };
  return visit(root.getChildren()) ?? fallback;
}

class RenumberOnlyOperation implements Operation {
  private updated = false;

  constructor(private root: Root) {}

  shouldStopPropagation() {
    return this.updated;
  }

  shouldUpdate() {
    return this.updated;
  }

  perform() {
    const before = this.root.print();
    recalculateNumericBullets(this.root);
    this.updated = this.root.print() !== before;
  }
}

export class SmartPaste implements Feature {
  constructor(
    private plugin: Plugin,
    private settings: Settings,
    private obsidianSettings: ObsidianSettings,
    private parser: Parser,
    private operationPerformer: OperationPerformer,
  ) {}

  async load() {
    this.plugin.registerEditorExtension(
      EditorView.domEventHandlers({
        paste: (event, view) => {
          const text = event.clipboardData?.getData("text/plain") ?? "";
          if (!text) {
            return false;
          }
          const editor = getEditorFromState(view.state);
          if (!editor) {
            return false;
          }
          const handled = this.pasteIntoEditor(editor, text);
          if (handled) {
            event.preventDefault();
          }
          return handled;
        },
      }),
    );
  }

  async unload() {}

  pasteIntoEditor(editor: MyEditor, clipboardText: string): boolean {
    if (!this.settings.smartPaste) {
      return false;
    }

    const selections = editor.listSelections();
    if (selections.length !== 1) {
      return false;
    }

    const parsedClipboard = parseClipboardList(clipboardText);
    if (!parsedClipboard) {
      return false;
    }

    const from = minPos(selections[0].anchor, selections[0].head);
    const to = maxPos(selections[0].anchor, selections[0].head);

    if (isInsideFencedCodeBlock(editor, from.line, from.ch)) {
      return false;
    }

    const root = this.parser.parse(editor, from);
    if (!root) {
      return false;
    }

    const targetList = root.getListUnderLine(from.line);
    if (!targetList) {
      return false;
    }

    const targetIndent = targetList.getFirstLineIndent();
    const unitIndent = detectUnitIndent(
      root,
      this.obsidianSettings.getDefaultIndentChars(),
    );

    if (parsedClipboard.kind === "headless-subtree") {
      const childLines = rebaseListLines(
        parsedClipboard.listLines,
        targetIndent + unitIndent,
        unitIndent,
      );
      const inserted = `${parsedClipboard.headText}\n${childLines.join("\n")}`;
      editor.replaceRange(inserted, from, to);
      const endLine = from.line + childLines.length;
      editor.setSelections([
        {
          anchor: { line: endLine, ch: editor.getLine(endLine).length },
          head: { line: endLine, ch: editor.getLine(endLine).length },
        },
      ]);
      this.renumberIfNeeded(editor);
      return true;
    }

    const [rootStart, rootEnd] = root.getContentRange();
    const endsAtLineAfterRoot = to.line === rootEnd.line + 1 && to.ch === 0;
    if (
      cmpPos(from, rootStart) < 0 ||
      (!endsAtLineAfterRoot && cmpPos(to, rootEnd) > 0)
    ) {
      return false;
    }

    // Shape 1: full list block
    const itemContentStart = targetList.getFirstLineContentStartAfterCheckbox();
    const itemContentEnd = targetList.getLastLineContentEnd();
    const isCollapsed = cmpPos(from, to) === 0;

    if (
      from.line === to.line &&
      ((targetList.getLineCount() === 1 &&
        isEmptyLineOrEmptyCheckbox(targetList.getLines()[0])) ||
        (!isCollapsed &&
          from.ch <= itemContentStart.ch &&
          cmpPos(to, itemContentEnd) >= 0))
    ) {
      const rebased = rebaseListLines(
        parsedClipboard.listLines,
        targetIndent,
        unitIndent,
      );
      const lineLen = editor.getLine(from.line).length;
      editor.replaceRange(
        rebased.join("\n"),
        { line: from.line, ch: 0 },
        { line: from.line, ch: lineLen },
      );
      const endLine = from.line + rebased.length - 1;
      editor.setSelections([
        {
          anchor: { line: endLine, ch: editor.getLine(endLine).length },
          head: { line: endLine, ch: editor.getLine(endLine).length },
        },
      ]);
      this.renumberIfNeeded(editor);
      return true;
    }

    if (from.line < to.line) {
      const lastLine = to.ch === 0 ? to.line - 1 : to.line;
      const rebased = rebaseListLines(
        parsedClipboard.listLines,
        targetIndent,
        unitIndent,
      );
      editor.replaceRange(
        rebased.join("\n"),
        { line: from.line, ch: 0 },
        { line: lastLine, ch: editor.getLine(lastLine).length },
      );
      const endLine = from.line + rebased.length - 1;
      editor.setSelections([
        {
          anchor: { line: endLine, ch: editor.getLine(endLine).length },
          head: { line: endLine, ch: editor.getLine(endLine).length },
        },
      ]);
      this.renumberIfNeeded(editor);
      return true;
    }

    if (
      isCollapsed &&
      from.line === itemContentStart.line &&
      from.ch <= itemContentStart.ch
    ) {
      const rebased = rebaseListLines(
        parsedClipboard.listLines,
        targetIndent,
        unitIndent,
      );
      editor.replaceRange(
        `${rebased.join("\n")}\n`,
        { line: from.line, ch: 0 },
        { line: from.line, ch: 0 },
      );
      const endLine = from.line + rebased.length - 1;
      editor.setSelections([
        {
          anchor: { line: endLine, ch: editor.getLine(endLine).length },
          head: { line: endLine, ch: editor.getLine(endLine).length },
        },
      ]);
      this.renumberIfNeeded(editor);
      return true;
    }

    if (isCollapsed && cmpPos(to, itemContentEnd) === 0) {
      const pasteAsChild = !targetList.isEmpty() && !targetList.isFoldRoot();
      const base = pasteAsChild
        ? targetList.getChildren()[0].getFirstLineIndent()
        : targetIndent;
      const insertAfterPos = pasteAsChild
        ? itemContentEnd
        : targetList.getContentEndIncludingChildren();
      const rebased = rebaseListLines(
        parsedClipboard.listLines,
        base,
        unitIndent,
      );
      editor.replaceRange(
        `\n${rebased.join("\n")}`,
        insertAfterPos,
        insertAfterPos,
      );
      const endLine = insertAfterPos.line + rebased.length;
      editor.setSelections([
        {
          anchor: { line: endLine, ch: editor.getLine(endLine).length },
          head: { line: endLine, ch: editor.getLine(endLine).length },
        },
      ]);
      this.renumberIfNeeded(editor);
      return true;
    }

    // Mid-line split paste
    const lineText = editor.getLine(from.line);
    const leftText = lineText.slice(0, from.ch);
    const rightText = lineText.slice(to.ch);
    const rebased = rebaseListLines(
      parsedClipboard.listLines,
      targetIndent,
      unitIndent,
    );
    const trailing =
      rightText.trim().length > 0
        ? `\n${targetIndent}${targetList.getBullet()}${targetList.getSpaceAfterBullet()}${rightText}`
        : "";
    editor.replaceRange(
      `${leftText}\n${rebased.join("\n")}${trailing}`,
      { line: from.line, ch: 0 },
      { line: from.line, ch: lineText.length },
    );
    const endLine = from.line + rebased.length;
    editor.setSelections([
      {
        anchor: { line: endLine, ch: editor.getLine(endLine).length },
        head: { line: endLine, ch: editor.getLine(endLine).length },
      },
    ]);
    this.renumberIfNeeded(editor);
    return true;
  }

  private renumberIfNeeded(editor: MyEditor) {
    const updatedRoot = this.parser.parse(editor, editor.getCursor());
    if (!updatedRoot) {
      return;
    }
    this.operationPerformer.applyOperation(
      updatedRoot,
      new RenumberOnlyOperation(updatedRoot),
      editor,
    );
  }
}
