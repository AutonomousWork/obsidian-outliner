import { Notice, Plugin } from "obsidian";

import { Feature } from "./Feature";

import { MyEditor } from "../editor";
import { resolveSelectedTopLists } from "../operations/selectionTargets";
import { List, maxPos, minPos } from "../root";
import { ObsidianSettings } from "../services/ObsidianSettings";
import { Parser } from "../services/Parser";
import { createEditorCallback } from "../utils/createEditorCallback";

function isFoldableList(item: List): boolean {
  return !item.isEmpty() || item.getLineCount() > 1;
}

export class ListsFoldingCommands implements Feature {
  constructor(
    private plugin: Plugin,
    private obsidianSettings: ObsidianSettings,
    private parser?: Parser,
  ) {}

  async load() {
    this.plugin.addCommand({
      id: "fold",
      icon: "chevrons-down-up",
      name: "Fold the list",
      editorCallback: createEditorCallback(this.fold),
      hotkeys: [
        {
          modifiers: ["Mod"],
          key: "ArrowUp",
        },
      ],
    });

    this.plugin.addCommand({
      id: "unfold",
      icon: "chevrons-up-down",
      name: "Unfold the list",
      editorCallback: createEditorCallback(this.unfold),
      hotkeys: [
        {
          modifiers: ["Mod"],
          key: "ArrowDown",
        },
      ],
    });

    this.plugin.addCommand({
      id: "focus-current-branch",
      icon: "locate",
      name: "Focus current branch (fold other branches)",
      editorCallback: createEditorCallback(this.focusCurrentBranch),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "fold-subtree-recursively",
      icon: "minimize-2",
      name: "Fold list and all sublists recursively",
      editorCallback: createEditorCallback(this.foldSubtreeRecursively),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "unfold-subtree-next-level",
      icon: "unfold-vertical",
      name: "Unfold one more level of sublists",
      editorCallback: createEditorCallback(this.unfoldSubtreeNextLevel),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "unfold-subtree-recursively",
      icon: "maximize-2",
      name: "Unfold list and all sublists recursively",
      editorCallback: createEditorCallback(this.unfoldSubtreeRecursively),
      hotkeys: [],
    });
  }

  async unload() {}

  private ensureFoldingEnabled(action: string): boolean {
    if (!this.obsidianSettings.getFoldSettings().foldIndent) {
      new Notice(
        `Unable to ${action} because folding is disabled. Please enable "Fold indent" in Obsidian settings.`,
        5000,
      );
      return false;
    }
    return true;
  }

  private resolveTargetLists(editor: MyEditor): List[] | null {
    if (!this.parser) {
      return null;
    }
    const selections = editor.listSelections();
    if (selections.length === 1) {
      const from = minPos(selections[0].anchor, selections[0].head);
      const to = maxPos(selections[0].anchor, selections[0].head);
      const parseLine =
        to.ch === 0 && to.line > from.line
          ? to.line - 1
          : editor.getCursor().line;
      const root = this.parser.parse(editor, { line: parseLine, ch: 0 });
      if (root) {
        return resolveSelectedTopLists(root);
      }
    }
    return null;
  }

  private setFold(editor: MyEditor, type: "fold" | "unfold") {
    if (!this.ensureFoldingEnabled(type)) {
      return true;
    }

    const selections = editor.listSelections();
    if (
      selections.length === 1 &&
      (selections[0].anchor.line !== selections[0].head.line ||
        selections[0].anchor.ch !== selections[0].head.ch)
    ) {
      const from = minPos(selections[0].anchor, selections[0].head);
      const to = maxPos(selections[0].anchor, selections[0].head);
      const parseLine =
        to.ch === 0 && to.line > from.line ? to.line - 1 : to.line;
      const root = this.parser?.parse(editor, { line: parseLine, ch: 0 });
      const selectedLists = root ? resolveSelectedTopLists(root) : null;
      const lines = selectedLists
        ? selectedLists.map((item) => item.getFirstLineContentStart().line)
        : Array.from(
            { length: parseLine - from.line + 1 },
            (_, idx) => from.line + idx,
          );

      if (type === "fold") {
        const bottomUp = [...lines].sort((a, b) => b - a);
        for (const line of bottomUp) {
          editor.fold(line);
        }
      } else {
        for (const line of lines) {
          editor.unfold(line);
        }
      }
      return true;
    }

    const cursor = editor.getCursor();

    if (type === "fold") {
      editor.fold(cursor.line);
    } else {
      editor.unfold(cursor.line);
    }

    return true;
  }

  private fold = (editor: MyEditor) => {
    return this.setFold(editor, "fold");
  };

  private unfold = (editor: MyEditor) => {
    return this.setFold(editor, "unfold");
  };

  private focusCurrentBranch = (editor: MyEditor) => {
    if (!this.ensureFoldingEnabled("fold")) {
      return true;
    }
    const root = this.parser?.parse(editor);
    if (!root) {
      return false;
    }
    const active = root.getListUnderCursor();
    if (!active) {
      return false;
    }

    const activePath = new Set<List>();
    let current: List | null = active;
    while (current && current !== root.getRootList()) {
      activePath.add(current);
      current = current.getParent();
    }

    const linesToUnfold = Array.from(activePath)
      .map((item) => item.getFirstLineContentStart().line)
      .sort((a, b) => a - b);
    for (const line of linesToUnfold) {
      editor.unfold(line);
    }

    const linesToFold: number[] = [];
    const collectOffPath = (items: List[]) => {
      for (const item of items) {
        if (activePath.has(item)) {
          if (item !== active) {
            collectOffPath(item.getChildren());
          }
        } else if (isFoldableList(item) && !item.isFoldRoot()) {
          linesToFold.push(item.getFirstLineContentStart().line);
        }
      }
    };
    collectOffPath(root.getChildren());

    linesToFold.sort((a, b) => b - a);
    for (const line of linesToFold) {
      editor.fold(line);
    }

    return true;
  };

  private foldSubtreeRecursively = (editor: MyEditor) => {
    if (!this.ensureFoldingEnabled("fold")) {
      return true;
    }
    const targets = this.resolveTargetLists(editor);
    if (!targets) {
      return false;
    }

    const foldableLines: number[] = [];
    const collect = (item: List) => {
      if (isFoldableList(item)) {
        foldableLines.push(item.getFirstLineContentStart().line);
      }
      for (const child of item.getChildren()) {
        collect(child);
      }
    };
    for (const target of targets) {
      collect(target);
    }

    // Unfold top-down first so inner ranges are accessible, then fold bottom-up
    const topDown = [...foldableLines].sort((a, b) => a - b);
    for (const line of topDown) {
      editor.unfold(line);
    }
    const bottomUp = [...foldableLines].sort((a, b) => b - a);
    for (const line of bottomUp) {
      editor.fold(line);
    }

    return true;
  };

  private unfoldSubtreeRecursively = (editor: MyEditor) => {
    if (!this.ensureFoldingEnabled("unfold")) {
      return true;
    }
    const targets = this.resolveTargetLists(editor);
    if (!targets) {
      return false;
    }

    const lines: number[] = [];
    const collect = (item: List) => {
      lines.push(item.getFirstLineContentStart().line);
      for (const child of item.getChildren()) {
        collect(child);
      }
    };
    for (const target of targets) {
      collect(target);
    }

    lines.sort((a, b) => a - b);
    for (const line of lines) {
      editor.unfold(line);
    }

    return true;
  };

  private unfoldSubtreeNextLevel = (editor: MyEditor) => {
    if (!this.ensureFoldingEnabled("unfold")) {
      return true;
    }
    const targets = this.resolveTargetLists(editor);
    if (!targets) {
      return false;
    }

    for (const target of targets) {
      this.unfoldOneLevelOfItem(editor, target);
    }

    return true;
  };

  private unfoldOneLevelOfItem(editor: MyEditor, target: List) {
    let currentLayer: List[] = [target];

    while (currentLayer.length > 0) {
      const foldedInLayer = currentLayer.filter((item) => item.isFoldRoot());
      if (foldedInLayer.length > 0) {
        const unfoldLines = foldedInLayer
          .map((item) => item.getFirstLineContentStart().line)
          .sort((a, b) => a - b);
        for (const line of unfoldLines) {
          editor.unfold(line);
        }

        const childFoldLines: number[] = [];
        for (const item of foldedInLayer) {
          for (const child of item.getChildren()) {
            if (isFoldableList(child) && !child.isFoldRoot()) {
              childFoldLines.push(child.getFirstLineContentStart().line);
            }
          }
        }
        childFoldLines.sort((a, b) => b - a);
        for (const line of childFoldLines) {
          editor.fold(line);
        }
        return;
      }

      const nextLayer: List[] = [];
      for (const item of currentLayer) {
        nextLayer.push(...item.getChildren());
      }
      currentLayer = nextLayer;
    }
  }
}
