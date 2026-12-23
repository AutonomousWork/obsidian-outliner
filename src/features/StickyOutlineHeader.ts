import { Plugin } from "obsidian";

import {
  EditorView,
  PluginValue,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";

import { Feature } from "./Feature";

import { MyEditor, MyEditorPosition, getEditorFromState } from "../editor";
import { List } from "../root";
import { Parser } from "../services/Parser";
import { Settings } from "../services/Settings";

const MAX_PINNED_ROWS = 4;

export interface PinnedAncestorItem {
  line: number;
  level: number;
  bullet: string;
  label: string;
  contentStart: MyEditorPosition;
}

export function computePinnedAncestors(
  editor: MyEditor,
  parser: Parser,
  topVisibleLine: number,
): PinnedAncestorItem[] {
  if (topVisibleLine <= 0 || topVisibleLine > editor.lastLine()) {
    return [];
  }

  const zoomRange = editor.getZoomRange();
  const minLine = zoomRange ? zoomRange.from.line : 0;
  if (topVisibleLine <= minLine) {
    return [];
  }
  if (zoomRange && topVisibleLine > zoomRange.to.line) {
    return [];
  }

  const root = parser.parse(editor, { line: topVisibleLine, ch: 0 });
  if (!root) {
    return [];
  }

  const activeItem = root.getListUnderLine(topVisibleLine);
  if (!activeItem) {
    return [];
  }

  const chain: List[] = [];
  let cursor: List | null = activeItem;
  while (cursor && cursor !== root.getRootList()) {
    const startLine = cursor.getFirstLineContentStart().line;
    const endLine = cursor.getContentEndIncludingChildren().line;
    if (
      startLine < topVisibleLine &&
      startLine >= minLine &&
      endLine >= topVisibleLine
    ) {
      chain.push(cursor);
    }
    cursor = cursor.getParent();
  }

  chain.reverse();

  const visibleChain =
    chain.length > MAX_PINNED_ROWS
      ? chain.slice(chain.length - MAX_PINNED_ROWS)
      : chain;

  return visibleChain.map((item) => ({
    line: item.getFirstLineContentStart().line,
    level: item.getLevel(),
    bullet: item.getBullet(),
    label: item.getLines()[0] ?? "",
    contentStart: item.getFirstLineContentStartAfterCheckbox(),
  }));
}

class StickyOutlineHeaderPluginValue implements PluginValue {
  private headerEl: HTMLElement;
  private editor: MyEditor | null = null;
  private scheduled = 0;
  private editorWait = 0;
  private lastSignature = "";

  constructor(
    private settings: Settings,
    private parser: Parser,
    private view: EditorView,
  ) {
    this.headerEl = this.view.dom.createDiv({
      cls: "outliner-plugin-sticky-header",
    });
    this.headerEl.hide();

    this.view.scrollDOM.addEventListener("scroll", this.scheduleUpdate);
    this.settings.onChange(this.scheduleUpdate);
    this.waitForEditor();
  }

  private waitForEditor = () => {
    const editor = getEditorFromState(this.view.state);
    if (!editor) {
      this.editorWait = this.view.dom.win.setTimeout(this.waitForEditor, 0);
      return;
    }
    this.editor = editor;
    this.scheduleUpdate();
  };

  private scheduleUpdate = () => {
    this.view.dom.win.clearTimeout(this.scheduled);
    this.scheduled = this.view.dom.win.setTimeout(this.recalculate, 0);
  };

  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || update.geometryChanged) {
      this.scheduleUpdate();
    }
  }

  private getTopVisibleLine(editor: MyEditor): number {
    if (typeof this.view.lineBlockAtHeight === "function") {
      if (
        typeof this.view.documentTop === "number" &&
        typeof this.view.scrollDOM?.getBoundingClientRect === "function"
      ) {
        const scrollerTop = this.view.scrollDOM.getBoundingClientRect().top;
        const docOffset = scrollerTop - this.view.documentTop;
        if (docOffset <= 0) {
          return 0;
        }
        const block = this.view.lineBlockAtHeight(docOffset + 4);
        return editor.offsetToPos(block.from).line;
      }

      const scrollTop = this.view.scrollDOM?.scrollTop ?? 0;
      if (scrollTop > 0) {
        const block = this.view.lineBlockAtHeight(scrollTop + 4);
        return editor.offsetToPos(block.from).line;
      }
    }

    const viewportFrom = this.view.viewport.from;
    const viewportRange = this.view.visibleRanges.find(
      (range) => range.to >= viewportFrom,
    );
    const fromOffset = Math.max(
      viewportFrom,
      viewportRange?.from ?? viewportFrom,
    );
    return editor.offsetToPos(fromOffset).line;
  }

  private recalculate = () => {
    if (!this.editor || !this.settings.stickyOutlineHeader) {
      this.lastSignature = "";
      this.headerEl.empty();
      this.headerEl.hide();
      return;
    }

    const topLine = this.getTopVisibleLine(this.editor);
    const ancestors = computePinnedAncestors(this.editor, this.parser, topLine);

    if (ancestors.length === 0) {
      this.lastSignature = "";
      this.headerEl.empty();
      this.headerEl.hide();
      return;
    }

    const signature = ancestors
      .map((a) => `${a.line}:${a.level}:${a.bullet}:${a.label}`)
      .join("\n");
    if (signature === this.lastSignature) {
      this.headerEl.show();
      return;
    }
    this.lastSignature = signature;

    this.headerEl.empty();
    for (const item of ancestors) {
      const row = this.headerEl.createDiv({
        cls: "outliner-plugin-sticky-row",
      });
      row.setCssStyles({
        paddingInlineStart: `${Math.max(0, item.level - 1) * 1.25}rem`,
      });
      row.createSpan({
        cls: "outliner-plugin-sticky-bullet",
        text: `${item.bullet} `,
      });
      row.createSpan({
        cls: "outliner-plugin-sticky-text",
        text: item.label,
      });

      row.addEventListener("mousedown", (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.editor) {
          return;
        }
        this.editor.setSelections([
          {
            anchor: item.contentStart,
            head: item.contentStart,
          },
        ]);
        const targetOffset = this.editor.posToOffset({
          line: item.line,
          ch: 0,
        });
        this.view.focus();
        this.view.dispatch({
          effects: EditorView.scrollIntoView(targetOffset, { y: "start" }),
        });
      });
    }

    this.headerEl.show();
  };

  destroy() {
    this.settings.removeCallback(this.scheduleUpdate);
    this.view.scrollDOM.removeEventListener("scroll", this.scheduleUpdate);
    this.view.dom.win.clearTimeout(this.scheduled);
    this.view.dom.win.clearTimeout(this.editorWait);
    this.headerEl.remove();
  }
}

export class StickyOutlineHeader implements Feature {
  constructor(
    private plugin: Plugin,
    private settings: Settings,
    private parser: Parser,
  ) {}

  async load() {
    this.plugin.registerEditorExtension(
      ViewPlugin.define(
        (view) =>
          new StickyOutlineHeaderPluginValue(this.settings, this.parser, view),
      ),
    );
  }

  async unload() {}
}
