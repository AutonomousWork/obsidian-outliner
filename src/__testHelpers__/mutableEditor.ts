import { Editor } from "obsidian";

import { foldService, foldState } from "@codemirror/language";
import { EditorState, TransactionSpec } from "@codemirror/state";

import {
  MyEditor,
  MyEditorPosition,
  MyEditorRange,
  MyEditorSelection,
} from "../editor";
import { maxPos, minPos } from "../root";
import { ChangesApplicator } from "../services/ChangesApplicator";
import { Logger } from "../services/Logger";
import { ObsidianSettings } from "../services/ObsidianSettings";
import { OperationPerformer } from "../services/OperationPerformer";
import { Parser } from "../services/Parser";
import { Settings } from "../services/Settings";

export interface MutableEditorInit {
  text: string;
  selections?: MyEditorSelection[];
  cursor?: MyEditorPosition;
  folds?: number[];
  zoomRange?: MyEditorRange | null;
}

const markdownFoldService = foldService.of((state, lineStart) => {
  const startLine = state.doc.lineAt(lineStart);
  const headingMatch = /^(#{1,6})\s/.exec(startLine.text);
  if (headingMatch) {
    const level = headingMatch[1].length;
    let endLine = startLine.number;
    for (let n = startLine.number + 1; n <= state.doc.lines; n++) {
      const next = state.doc.line(n);
      const nextHeading = /^(#{1,6})\s/.exec(next.text);
      if (nextHeading && nextHeading[1].length <= level) {
        break;
      }
      endLine = n;
    }
    if (endLine > startLine.number) {
      return { from: startLine.to, to: state.doc.line(endLine).to };
    }
    return null;
  }

  const baseIndent = startLine.text.match(/^[ \t]*/)?.[0].length ?? 0;
  if (startLine.text.trim().length === 0) {
    return null;
  }
  let lastFoldLine = startLine.number;
  for (let n = startLine.number + 1; n <= state.doc.lines; n++) {
    const next = state.doc.line(n);
    if (next.text.trim().length === 0) {
      break;
    }
    const nextIndent = next.text.match(/^[ \t]*/)?.[0].length ?? 0;
    if (nextIndent <= baseIndent) {
      break;
    }
    lastFoldLine = n;
  }
  if (lastFoldLine > startLine.number) {
    return { from: startLine.to, to: state.doc.line(lastFoldLine).to };
  }
  return null;
});

export interface MutableTestEditor extends MyEditor {
  rawEditor: Editor;
}

export function makeMutableEditor(init: MutableEditorInit): MutableTestEditor {
  let cmState = EditorState.create({
    doc: init.text,
    extensions: [foldState, markdownFoldService],
  });

  let selections: MyEditorSelection[] = init.selections
    ? init.selections.map((s) => ({
        anchor: { ...s.anchor },
        head: { ...s.head },
      }))
    : [
        {
          anchor: init.cursor ? { ...init.cursor } : { line: 0, ch: 0 },
          head: init.cursor ? { ...init.cursor } : { line: 0, ch: 0 },
        },
      ];
  const zoomRange = init.zoomRange ?? null;

  const posToOffset = (pos: MyEditorPosition): number => {
    const clampedLine = Math.max(1, Math.min(pos.line + 1, cmState.doc.lines));
    const lineObj = cmState.doc.line(clampedLine);
    if (pos.line + 1 > cmState.doc.lines) {
      return cmState.doc.length;
    }
    return lineObj.from + Math.max(0, Math.min(pos.ch, lineObj.length));
  };

  const offsetToPos = (offset: number): MyEditorPosition => {
    const clamped = Math.max(0, Math.min(offset, cmState.doc.length));
    const lineObj = cmState.doc.lineAt(clamped);
    return { line: lineObj.number - 1, ch: clamped - lineObj.from };
  };

  const cm = {
    get state() {
      return cmState;
    },
    dispatch(spec: TransactionSpec) {
      cmState = cmState.update(spec).state;
    },
    lineBlockAt(pos: number) {
      const lineObj = cmState.doc.lineAt(
        Math.max(0, Math.min(pos, cmState.doc.length)),
      );
      return {
        from: lineObj.from,
        to: lineObj.to,
        top: (lineObj.number - 1) * 20,
        bottom: lineObj.number * 20,
        height: 20,
      };
    },
    contentDOM: {
      contains: () => false,
      querySelectorAll: (): Element[] => [],
    },
    dom: {
      parentElement: null as HTMLElement | null,
    },
  };

  const rawEditor = {
    cm,
    getCursor: () => ({ ...selections[selections.length - 1].head }),
    setCursor: (pos: MyEditorPosition) => {
      selections = [{ anchor: { ...pos }, head: { ...pos } }];
    },
    getLine: (n: number) => {
      if (n < 0 || n >= cmState.doc.lines) return "";
      return cmState.doc.line(n + 1).text;
    },
    lastLine: () => cmState.doc.lines - 1,
    listSelections: () =>
      selections.map((s) => ({
        anchor: { ...s.anchor },
        head: { ...s.head },
      })),
    setSelections: (next: MyEditorSelection[]) => {
      selections = next.map((s) => ({
        anchor: { ...s.anchor },
        head: { ...s.head },
      }));
    },
    getRange: (from: MyEditorPosition, to: MyEditorPosition) => {
      const start = posToOffset(minPos(from, to));
      const end = posToOffset(maxPos(from, to));
      return cmState.doc.sliceString(start, end);
    },
    replaceRange: (
      replacement: string,
      from: MyEditorPosition,
      to?: MyEditorPosition,
    ) => {
      const actualTo = to ?? from;
      const start = posToOffset(minPos(from, actualTo));
      const end = posToOffset(maxPos(from, actualTo));
      cmState = cmState.update({
        changes: { from: start, to: end, insert: replacement },
      }).state;
    },
    setValue: (text: string) => {
      cmState = EditorState.create({
        doc: text,
        extensions: [foldState, markdownFoldService],
      });
    },
    getValue: () => cmState.doc.toString(),
    offsetToPos,
    posToOffset,
  } as unknown as Editor;

  const myEditor = new MyEditor(rawEditor) as MutableTestEditor;
  myEditor.rawEditor = rawEditor;

  if (zoomRange) {
    myEditor.getZoomRange = () => zoomRange;
  }

  if (init.folds && init.folds.length > 0) {
    const sortedBottomUp = [...init.folds].sort((a, b) => b - a);
    for (const line of sortedBottomUp) {
      myEditor.fold(line);
    }
  }

  return myEditor;
}

export async function makeOutlinerHarness(
  opts: {
    useTab?: boolean;
    tabSize?: number;
    foldIndent?: boolean;
  } = {},
) {
  const settings = new Settings({
    loadData: async () => null,
    saveData: async () => {},
  });
  await settings.load();

  const app = {
    vault: {
      config: {
        useTab: opts.useTab ?? false,
        tabSize: opts.tabSize ?? 2,
        foldIndent: opts.foldIndent ?? true,
        legacyEditor: false,
        cssTheme: "",
      },
    },
  };
  const obsidianSettings = new ObsidianSettings(app as never);
  const logger = new Logger(settings);
  const parser = new Parser(logger, settings);
  const changesApplicator = new ChangesApplicator();
  const operationPerformer = new OperationPerformer(parser, changesApplicator);

  return {
    settings,
    obsidianSettings,
    parser,
    changesApplicator,
    operationPerformer,
  };
}
