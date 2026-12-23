import { Plugin } from "obsidian";

import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";

import { Feature } from "./Feature";

import { MyEditor } from "../editor";
import { List, maxPos, minPos } from "../root";
import { ObsidianSettings } from "../services/ObsidianSettings";
import { Parser } from "../services/Parser";
import { Settings } from "../services/Settings";
import { createEditorCallback } from "../utils/createEditorCallback";

const VISUAL_HEADING_BODY_CLASS = "outliner-plugin-visual-heading-indent";
const ATX_HEADING_RE = /^( {0,3})(#{1,6})([ \t]+)(.*)$/;
const FENCE_RE = /^ {0,3}(?:```|~~~)/;
const LIST_LINE_RE = /^([ \t]*)([-*+]|\d+\.)([ \t])(.*)$/;

export interface HeadingDecorationEntry {
  line: number;
  level: number;
  cls: string;
}

export function computeHeadingIndentDecorations(
  state: EditorState,
  visibleRanges: readonly { from: number; to: number }[],
): HeadingDecorationEntry[] {
  if (state.doc.lines === 0 || visibleRanges.length === 0) {
    return [];
  }

  const maxVisiblePos = visibleRanges[visibleRanges.length - 1].to;
  const maxVisibleLine = state.doc.lineAt(
    Math.min(maxVisiblePos, state.doc.length),
  ).number;

  const fencedLines = new Set<number>();
  let inFence = false;
  for (let lineNo = 1; lineNo <= maxVisibleLine; lineNo++) {
    const text = state.doc.line(lineNo).text;
    if (FENCE_RE.test(text)) {
      fencedLines.add(lineNo);
      inFence = !inFence;
    } else if (inFence) {
      fencedLines.add(lineNo);
    }
  }

  const entries: HeadingDecorationEntry[] = [];
  const seenLines = new Set<number>();

  for (const range of visibleRanges) {
    const startLine = state.doc.lineAt(
      Math.max(0, Math.min(range.from, state.doc.length)),
    ).number;
    const endLine = state.doc.lineAt(
      Math.max(0, Math.min(range.to, state.doc.length)),
    ).number;

    for (let lineNo = startLine; lineNo <= endLine; lineNo++) {
      if (seenLines.has(lineNo) || fencedLines.has(lineNo)) {
        continue;
      }
      seenLines.add(lineNo);
      const lineObj = state.doc.line(lineNo);
      const match = ATX_HEADING_RE.exec(lineObj.text);
      if (!match) {
        continue;
      }
      const level = match[2].length;
      if (level >= 2) {
        entries.push({
          line: lineNo - 1,
          level,
          cls: `outliner-plugin-heading-indent outliner-plugin-heading-h${level}`,
        });
      }
    }
  }

  entries.sort((a, b) => a.line - b.line);
  return entries;
}

function buildDecorationSet(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const entries = computeHeadingIndentDecorations(
    view.state,
    view.visibleRanges,
  );
  for (const entry of entries) {
    const lineFrom = view.state.doc.line(entry.line + 1).from;
    builder.add(lineFrom, lineFrom, Decoration.line({ class: entry.cls }));
  }
  return builder.finish();
}

const headingIndentViewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorationSet(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildDecorationSet(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);

function buildEditorFencedLines(editor: MyEditor): Set<number> {
  const fenced = new Set<number>();
  let inFence = false;
  const total = editor.lastLine();
  for (let i = 0; i <= total; i++) {
    const text = editor.getLine(i);
    if (FENCE_RE.test(text)) {
      fenced.add(i);
      inFence = !inFence;
    } else if (inFence) {
      fenced.add(i);
    }
  }
  return fenced;
}

function findBaseHeadingLevelBefore(
  editor: MyEditor,
  beforeLine: number,
  fenced: Set<number>,
): number {
  for (let i = beforeLine - 1; i >= 0; i--) {
    if (fenced.has(i)) {
      continue;
    }
    const match = ATX_HEADING_RE.exec(editor.getLine(i));
    if (match) {
      return match[2].length;
    }
  }

  const last = editor.lastLine();
  for (let i = 0; i <= last; i++) {
    if (fenced.has(i)) {
      continue;
    }
    const match = ATX_HEADING_RE.exec(editor.getLine(i));
    if (match && match[2].length === 1) {
      return 1;
    }
  }

  return 0;
}

function cleanItemTitle(item: List): string {
  const checkbox = item.getRawCheckboxPrefix();
  return (item.getLines()[0] ?? "").slice(checkbox.length);
}

function measureIndentWidth(indent: string): number {
  let width = 0;
  for (const ch of indent) {
    width += ch === "\t" ? 4 : 1;
  }
  return width;
}

function rebaseListSequence(
  lines: string[],
  baseIndent: string,
  unitIndent: string,
): string[] {
  const widths: number[] = [];
  for (const line of lines) {
    const m = LIST_LINE_RE.exec(line);
    if (m) {
      widths.push(measureIndentWidth(m[1]));
    }
  }
  if (widths.length === 0) {
    return lines.map((l) => `${baseIndent}${l.trim()}`);
  }
  const minW = Math.min(...widths);
  const stack = [minW];
  let depth = 0;
  const out: string[] = [];

  for (const line of lines) {
    const m = LIST_LINE_RE.exec(line);
    if (m) {
      const [, rawIndent, marker, space, rest] = m;
      const w = measureIndentWidth(rawIndent);
      if (w > stack[stack.length - 1]) {
        stack.push(w);
      } else {
        while (stack.length > 1 && stack[stack.length - 1] > w) {
          stack.pop();
        }
      }
      depth = stack.length - 1;
      out.push(
        `${baseIndent}${unitIndent.repeat(depth)}${marker}${space}${rest}`,
      );
    } else {
      out.push(`${baseIndent}${unitIndent.repeat(depth)}  ${line.trim()}`);
    }
  }

  return out;
}

export class HeadingOutlineSwap implements Feature {
  private registeredDocs = new Set<Document>();

  constructor(
    private plugin: Plugin,
    private settings: Settings,
    private obsidianSettings: ObsidianSettings,
    private parser: Parser,
  ) {}

  async load() {
    this.plugin.registerEditorExtension(headingIndentViewPlugin);

    const workspace = this.plugin.app?.workspace;
    if (workspace) {
      if (workspace.on && this.plugin.registerEvent) {
        this.plugin.registerEvent(
          workspace.on("window-open", (workspaceWindow, win) => {
            this.registerDoc(workspaceWindow.doc || win.document);
          }),
        );
        this.plugin.registerEvent(
          workspace.on("window-close", (workspaceWindow, win) => {
            this.unregisterDoc(workspaceWindow.doc || win.document);
          }),
        );
      }
      if (workspace.containerEl?.ownerDocument) {
        this.registerDoc(workspace.containerEl.ownerDocument);
      }
      workspace.iterateAllLeaves?.((leaf) => {
        this.registerDoc(leaf.getContainer()?.doc);
      });
    }

    this.settings.onChange(this.syncBodyClasses);
    this.syncBodyClasses();

    this.plugin.addCommand({
      id: "toggle-bullet-heading",
      icon: "heading",
      name: "Swap bullet and Markdown heading",
      editorCallback: createEditorCallback(this.toggleBulletHeading),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "promote-heading-level",
      icon: "heading-1",
      name: "Promote heading level (or convert bullet to heading)",
      editorCallback: createEditorCallback(this.promoteHeadingLevel),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "demote-heading-level",
      icon: "heading-2",
      name: "Demote heading level (or convert H6 to bullet)",
      editorCallback: createEditorCallback(this.demoteHeadingLevel),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "promote-outline-to-headings",
      icon: "list-tree",
      name: "Promote top list levels to Markdown headings",
      editorCallback: createEditorCallback(this.promoteOutlineToHeadings),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "collapse-section-to-bullets",
      icon: "list",
      name: "Convert heading section and subheadings into nested list",
      editorCallback: createEditorCallback(this.collapseSectionToBullets),
      hotkeys: [],
    });
  }

  async unload() {
    this.settings.removeCallback(this.syncBodyClasses);
    for (const doc of Array.from(this.registeredDocs)) {
      this.unregisterDoc(doc);
    }
  }

  private registerDoc(doc: Document | null | undefined) {
    if (!doc || !doc.body || this.registeredDocs.has(doc)) {
      return;
    }
    this.registeredDocs.add(doc);
    this.applyBodyClassToDoc(doc);
  }

  private unregisterDoc(doc: Document | null | undefined) {
    if (!doc) {
      return;
    }
    doc.body?.classList.remove(VISUAL_HEADING_BODY_CLASS);
    this.registeredDocs.delete(doc);
  }

  private applyBodyClassToDoc(doc: Document) {
    if (this.settings.visuallyIndentHeadings) {
      doc.body?.classList.add(VISUAL_HEADING_BODY_CLASS);
    } else {
      doc.body?.classList.remove(VISUAL_HEADING_BODY_CLASS);
    }
  }

  private syncBodyClasses = () => {
    for (const doc of this.registeredDocs) {
      this.applyBodyClassToDoc(doc);
    }
  };

  private toggleBulletHeading = (editor: MyEditor): boolean => {
    const cursor = editor.getCursor();
    const fenced = buildEditorFencedLines(editor);
    if (fenced.has(cursor.line)) {
      return false;
    }

    const lineText = editor.getLine(cursor.line);
    if (ATX_HEADING_RE.test(lineText)) {
      return this.convertHeadingToBullet(editor, cursor.line, fenced);
    }

    return this.convertBulletAtCursorToHeading(editor, fenced);
  };

  private promoteHeadingLevel = (editor: MyEditor): boolean => {
    const cursor = editor.getCursor();
    const fenced = buildEditorFencedLines(editor);
    if (fenced.has(cursor.line)) {
      return false;
    }

    const lineText = editor.getLine(cursor.line);
    const match = ATX_HEADING_RE.exec(lineText);
    if (!match) {
      return this.convertBulletAtCursorToHeading(editor, fenced);
    }

    const [, leading, hashes, spaces, title] = match;
    const level = hashes.length;
    if (level <= 1) {
      return true;
    }

    const oldPrefixLen = leading.length + hashes.length + spaces.length;
    const nextHashes = "#".repeat(level - 1);
    const nextLine = `${nextHashes} ${title}`;
    const newPrefixLen = nextHashes.length + 1;
    editor.replaceRange(
      nextLine,
      { line: cursor.line, ch: 0 },
      { line: cursor.line, ch: lineText.length },
    );
    const nextCh = Math.max(0, newPrefixLen + (cursor.ch - oldPrefixLen));
    editor.setSelections([
      {
        anchor: { line: cursor.line, ch: nextCh },
        head: { line: cursor.line, ch: nextCh },
      },
    ]);
    return true;
  };

  private demoteHeadingLevel = (editor: MyEditor): boolean => {
    const cursor = editor.getCursor();
    const fenced = buildEditorFencedLines(editor);
    if (fenced.has(cursor.line)) {
      return false;
    }

    const lineText = editor.getLine(cursor.line);
    const match = ATX_HEADING_RE.exec(lineText);
    if (!match) {
      return false;
    }

    const [, leading, hashes, spaces, title] = match;
    const level = hashes.length;
    if (level >= 6) {
      return this.convertHeadingToBullet(editor, cursor.line, fenced);
    }

    const oldPrefixLen = leading.length + hashes.length + spaces.length;
    const nextHashes = "#".repeat(level + 1);
    const nextLine = `${nextHashes} ${title}`;
    const newPrefixLen = nextHashes.length + 1;
    editor.replaceRange(
      nextLine,
      { line: cursor.line, ch: 0 },
      { line: cursor.line, ch: lineText.length },
    );
    const nextCh = Math.max(0, newPrefixLen + (cursor.ch - oldPrefixLen));
    editor.setSelections([
      {
        anchor: { line: cursor.line, ch: nextCh },
        head: { line: cursor.line, ch: nextCh },
      },
    ]);
    return true;
  };

  private convertBulletAtCursorToHeading(
    editor: MyEditor,
    fenced: Set<number>,
  ): boolean {
    const cursor = editor.getCursor();
    const root = this.parser.parse(editor, cursor);
    if (!root) {
      return false;
    }

    const clonedRoot = root.clone();
    const list = clonedRoot.getListUnderLine(cursor.line);
    if (!list) {
      return false;
    }

    const itemRange = clonedRoot.getContentLinesRangeOf(list);
    if (!itemRange) {
      return false;
    }
    const itemStartLine = itemRange[0];
    const subtreeEndLine = list.getContentEndIncludingChildren().line;

    const baseBefore = findBaseHeadingLevelBefore(
      editor,
      clonedRoot.getContentStart().line,
      fenced,
    );
    const headingLevel = Math.max(1, Math.min(6, baseBefore + list.getLevel()));
    const hashes = "#".repeat(headingLevel);
    const title = cleanItemTitle(list);
    const oldTextStartCh =
      list.getFirstLineIndent().length +
      list.getBullet().length +
      list.getSpaceAfterBullet().length +
      list.getRawCheckboxPrefix().length;

    const outLines: string[] = [`${hashes} ${title}`];
    for (const noteLine of list.getLines().slice(1)) {
      outLines.push(noteLine);
    }

    const children = list.getChildren();
    if (children.length > 0) {
      const stripLen = children[0].getFirstLineIndent().length;
      for (const child of children) {
        child.unindentContent(0, stripLen);
        outLines.push(child.print().replace(/\n$/, ""));
      }
    }

    const rootEndLine = clonedRoot.getContentEnd().line;
    let replaceEndLine = subtreeEndLine;

    // Prevent trailing indented siblings from turning into an indented code block
    if (list.getLevel() > 1 && subtreeEndLine < rootEndLine) {
      const stripIndentLen = list.getFirstLineIndent().length;
      outLines.push("");
      for (let l = subtreeEndLine + 1; l <= rootEndLine; l++) {
        const rawLine = editor.getLine(l);
        const leadingLen = rawLine.match(/^[ \t]*/)?.[0].length ?? 0;
        outLines.push(rawLine.slice(Math.min(leadingLen, stripIndentLen)));
      }
      replaceEndLine = rootEndLine;
    }

    editor.replaceRange(
      outLines.join("\n"),
      { line: itemStartLine, ch: 0 },
      { line: replaceEndLine, ch: editor.getLine(replaceEndLine).length },
    );

    const newTextStartCh = hashes.length + 1;
    const notesIndentLen = list.getNotesIndent()?.length ?? 0;
    const nextCh =
      cursor.line === itemStartLine
        ? Math.max(0, newTextStartCh + (cursor.ch - oldTextStartCh))
        : cursor.line > itemStartLine && cursor.line <= itemRange[1]
          ? Math.max(0, cursor.ch - notesIndentLen)
          : cursor.ch;
    editor.setSelections([
      {
        anchor: { line: cursor.line, ch: nextCh },
        head: { line: cursor.line, ch: nextCh },
      },
    ]);
    return true;
  }

  private convertHeadingToBullet(
    editor: MyEditor,
    headingLine: number,
    fenced: Set<number>,
  ): boolean {
    const cursor = editor.getCursor();
    const headingText = editor.getLine(headingLine);
    const match = ATX_HEADING_RE.exec(headingText);
    if (!match) {
      return false;
    }

    const [, leading, hashes, spaces, title] = match;
    const oldPrefixLen = leading.length + hashes.length + spaces.length;
    const unitIndent = this.obsidianSettings.getDefaultIndentChars();

    let targetIndent = "";
    let bulletMarker = "-";
    for (let prev = headingLine - 1; prev >= 0; prev--) {
      if (fenced.has(prev)) {
        break;
      }
      const prevText = editor.getLine(prev);
      if (prevText.trim().length === 0) {
        continue;
      }
      const prevRoot = this.parser.parse(editor, { line: prev, ch: 0 });
      if (prevRoot) {
        const topFirst = prevRoot.getChildren()[0];
        if (topFirst) {
          targetIndent = topFirst.getFirstLineIndent();
          const b = topFirst.getBullet();
          bulletMarker = /^[-*+]$/.test(b) ? b : "-";
        }
      }
      break;
    }

    // Collect owned tight body (or single-blank-line-separated list block) below heading
    let bodyStart = headingLine + 1;
    const totalLines = editor.lastLine();
    if (
      bodyStart <= totalLines &&
      editor.getLine(bodyStart).trim().length === 0 &&
      bodyStart + 1 <= totalLines &&
      LIST_LINE_RE.test(editor.getLine(bodyStart + 1))
    ) {
      bodyStart++;
    }

    const bodyLines: string[] = [];
    let replaceEndLine = headingLine;
    for (let l = bodyStart; l <= totalLines; l++) {
      if (fenced.has(l)) {
        break;
      }
      const line = editor.getLine(l);
      if (line.trim().length === 0 || ATX_HEADING_RE.test(line)) {
        break;
      }
      bodyLines.push(line);
      replaceEndLine = l;
    }

    const outLines: string[] = [`${targetIndent}${bulletMarker} ${title}`];
    if (bodyLines.length > 0) {
      const childBase = targetIndent + unitIndent;
      let idx = 0;
      while (idx < bodyLines.length && !LIST_LINE_RE.test(bodyLines[idx])) {
        outLines.push(`${targetIndent}  ${bodyLines[idx].trim()}`);
        idx++;
      }
      if (idx < bodyLines.length) {
        outLines.push(
          ...rebaseListSequence(bodyLines.slice(idx), childBase, unitIndent),
        );
      }
    }

    editor.replaceRange(
      outLines.join("\n"),
      { line: headingLine, ch: 0 },
      { line: replaceEndLine, ch: editor.getLine(replaceEndLine).length },
    );

    const newPrefixLen = targetIndent.length + bulletMarker.length + 1;
    const nextCh =
      cursor.line === headingLine
        ? Math.max(0, newPrefixLen + (cursor.ch - oldPrefixLen))
        : cursor.ch;
    editor.setSelections([
      {
        anchor: { line: headingLine, ch: nextCh },
        head: { line: headingLine, ch: nextCh },
      },
    ]);
    return true;
  }

  private promoteOutlineToHeadings = (editor: MyEditor): boolean => {
    const root = this.parser.parse(editor);
    if (!root) {
      return false;
    }

    const fenced = buildEditorFencedLines(editor);
    const cloned = root.clone();
    const [rootStart, rootEnd] = cloned.getContentRange();
    const baseBefore = findBaseHeadingLevelBefore(
      editor,
      rootStart.line,
      fenced,
    );
    const h1Level = Math.max(1, Math.min(6, baseBefore + 1));
    const h2Level = Math.min(6, h1Level + 1);

    const outLines: string[] = [];

    for (const topItem of cloned.getChildren()) {
      outLines.push(`${"#".repeat(h1Level)} ${cleanItemTitle(topItem)}`);
      for (const note of topItem.getLines().slice(1)) {
        outLines.push(note);
      }

      const level2Children = topItem.getChildren();
      const promoteLevel2 = level2Children.some((c) => !c.isEmpty());

      if (!promoteLevel2) {
        if (level2Children.length > 0) {
          const stripLen = level2Children[0].getFirstLineIndent().length;
          for (const c2 of level2Children) {
            c2.unindentContent(0, stripLen);
            outLines.push(c2.print().replace(/\n$/, ""));
          }
        }
      } else {
        for (const c2 of level2Children) {
          outLines.push(`${"#".repeat(h2Level)} ${cleanItemTitle(c2)}`);
          for (const note of c2.getLines().slice(1)) {
            outLines.push(note);
          }
          const level3Children = c2.getChildren();
          if (level3Children.length > 0) {
            const stripLen = level3Children[0].getFirstLineIndent().length;
            for (const c3 of level3Children) {
              c3.unindentContent(0, stripLen);
              outLines.push(c3.print().replace(/\n$/, ""));
            }
          }
        }
      }
    }

    editor.replaceRange(
      outLines.join("\n"),
      { line: rootStart.line, ch: 0 },
      { line: rootEnd.line, ch: rootEnd.ch },
    );
    editor.setSelections([
      {
        anchor: { line: rootStart.line, ch: h1Level + 1 },
        head: { line: rootStart.line, ch: h1Level + 1 },
      },
    ]);
    return true;
  };

  private collapseSectionToBullets = (editor: MyEditor): boolean => {
    const fenced = buildEditorFencedLines(editor);
    const selections = editor.listSelections();
    const sel = selections[0];
    const from = minPos(sel.anchor, sel.head);
    const to = maxPos(sel.anchor, sel.head);
    const lastSelLine =
      to.ch === 0 && to.line > from.line ? to.line - 1 : to.line;

    let startHeadingLine = -1;
    for (let l = from.line; l >= 0; l--) {
      if (fenced.has(l)) {
        continue;
      }
      if (ATX_HEADING_RE.test(editor.getLine(l))) {
        startHeadingLine = l;
        break;
      }
    }
    if (startHeadingLine < 0) {
      return false;
    }

    let rootHeadingLevel = ATX_HEADING_RE.exec(
      editor.getLine(startHeadingLine),
    )[2].length;
    for (let l = startHeadingLine; l <= lastSelLine; l++) {
      if (fenced.has(l)) {
        continue;
      }
      const m = ATX_HEADING_RE.exec(editor.getLine(l));
      if (m && m[2].length < rootHeadingLevel) {
        rootHeadingLevel = m[2].length;
      }
    }

    const totalLines = editor.lastLine();
    let endLine = startHeadingLine;
    for (let l = startHeadingLine + 1; l <= totalLines; l++) {
      if (!fenced.has(l) && l > lastSelLine) {
        const m = ATX_HEADING_RE.exec(editor.getLine(l));
        if (m && m[2].length <= rootHeadingLevel) {
          break;
        }
      }
      endLine = l;
    }

    while (
      endLine > startHeadingLine &&
      editor.getLine(endLine).trim().length === 0
    ) {
      endLine--;
    }

    const unitIndent = this.obsidianSettings.getDefaultIndentChars();
    const levelStack: number[] = [rootHeadingLevel];
    let headingDepth = 0;
    const outLines: string[] = [];

    let l = startHeadingLine;
    while (l <= endLine) {
      const line = editor.getLine(l);
      if (fenced.has(l)) {
        outLines.push(`${unitIndent.repeat(headingDepth)}  ${line}`);
        l++;
        continue;
      }

      if (line.trim().length === 0) {
        l++;
        continue;
      }

      if (!fenced.has(l)) {
        const headingMatch = ATX_HEADING_RE.exec(line);
        if (headingMatch) {
          const level = headingMatch[2].length;
          const title = headingMatch[4];
          if (level > levelStack[levelStack.length - 1]) {
            levelStack.push(level);
          } else {
            while (
              levelStack.length > 1 &&
              levelStack[levelStack.length - 1] > level
            ) {
              levelStack.pop();
            }
          }
          headingDepth = levelStack.length - 1;
          outLines.push(`${unitIndent.repeat(headingDepth)}- ${title}`);
          l++;
          continue;
        }
      }

      if (!fenced.has(l) && LIST_LINE_RE.test(line)) {
        const listBlock: string[] = [];
        while (l <= endLine) {
          const candidate = editor.getLine(l);
          if (
            candidate.trim().length === 0 ||
            (!fenced.has(l) && ATX_HEADING_RE.test(candidate))
          ) {
            break;
          }
          listBlock.push(candidate);
          l++;
        }
        outLines.push(
          ...rebaseListSequence(
            listBlock,
            unitIndent.repeat(headingDepth + 1),
            unitIndent,
          ),
        );
        continue;
      }

      outLines.push(`${unitIndent.repeat(headingDepth)}  ${line.trim()}`);
      l++;
    }

    editor.replaceRange(
      outLines.join("\n"),
      { line: startHeadingLine, ch: 0 },
      { line: endLine, ch: editor.getLine(endLine).length },
    );
    editor.setSelections([
      {
        anchor: { line: startHeadingLine, ch: 2 },
        head: { line: startHeadingLine, ch: 2 },
      },
    ]);
    return true;
  };
}
