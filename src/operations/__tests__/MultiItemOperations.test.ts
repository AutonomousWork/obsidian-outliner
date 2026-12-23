import { Plugin } from "obsidian";

import {
  makeMutableEditor,
  makeOutlinerHarness,
} from "../../__testHelpers__/mutableEditor";
import { ListsFoldingCommands } from "../../features/ListsFoldingCommands";
import { IndentList } from "../IndentList";
import { MoveListDown } from "../MoveListDown";
import { MoveListToDifferentPosition } from "../MoveListToDifferentPosition";
import { MoveListUp } from "../MoveListUp";
import { OutdentList } from "../OutdentList";

jest.mock("obsidian", () => ({ Notice: jest.fn() }), { virtual: true });

describe("Multi-item subtree operations (public seam)", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, "window");
  });

  test("indents multiple selected sibling items together with their subtrees and renumbers ordered lists", async () => {
    const { operationPerformer } = await makeOutlinerHarness();
    const editor = makeMutableEditor({
      text: [
        "1. First",
        "2. Second",
        "  1. Second child",
        "3. Third",
        "4. Fourth",
      ].join("\n"),
      selections: [
        {
          anchor: { line: 1, ch: 3 },
          head: { line: 3, ch: 8 },
        },
      ],
    });

    const res = operationPerformer.perform(
      (root) => new IndentList(root, "  "),
      editor,
    );

    expect(res).toEqual({ shouldUpdate: true, shouldStopPropagation: true });
    expect(editor.getValue()).toBe(
      [
        "1. First",
        "  1. Second",
        "    1. Second child",
        "  2. Third",
        "2. Fourth",
      ].join("\n"),
    );
    expect(editor.listSelections()).toEqual([
      {
        anchor: { line: 1, ch: 5 },
        head: { line: 3, ch: 10 },
      },
    ]);
  });

  test("does not partially indent when the first selected sibling has no previous sibling", async () => {
    const { operationPerformer } = await makeOutlinerHarness();
    const initial = "- First\n- Second\n- Third";
    const editor = makeMutableEditor({
      text: initial,
      selections: [
        {
          anchor: { line: 0, ch: 2 },
          head: { line: 1, ch: 8 },
        },
      ],
    });

    const res = operationPerformer.perform(
      (root) => new IndentList(root, "  "),
      editor,
    );

    expect(res).toEqual({ shouldUpdate: false, shouldStopPropagation: true });
    expect(editor.getValue()).toBe(initial);
  });

  test("outdents multiple selected sibling subtrees in original order without reversing them", async () => {
    const { operationPerformer } = await makeOutlinerHarness();
    const editor = makeMutableEditor({
      text: [
        "- Parent",
        "  - Keep 1",
        "  - Outdent A",
        "    - Sub A",
        "  - Outdent B",
        "  - Keep 2",
      ].join("\n"),
      selections: [
        {
          anchor: { line: 4, ch: 13 },
          head: { line: 2, ch: 4 },
        },
      ],
    });

    const res = operationPerformer.perform(
      (root) => new OutdentList(root),
      editor,
    );

    expect(res).toEqual({ shouldUpdate: true, shouldStopPropagation: true });
    expect(editor.getValue()).toBe(
      [
        "- Parent",
        "  - Keep 1",
        "  - Keep 2",
        "- Outdent A",
        "  - Sub A",
        "- Outdent B",
      ].join("\n"),
    );
    // Reversed selection direction is preserved across the moved items
    expect(editor.listSelections()).toEqual([
      {
        anchor: { line: 5, ch: 11 },
        head: { line: 3, ch: 2 },
      },
    ]);
  });

  test("moves multiple selected sibling subtrees up and down repeatedly, including half-open line selections", async () => {
    const { operationPerformer } = await makeOutlinerHarness();
    const editor = makeMutableEditor({
      text: [
        "- One",
        "  - One child",
        "- Two",
        "  - Two child",
        "- Three",
        "- Four",
      ].join("\n"),
      // Half-open selection covering Two (plus its child) and Three, ending at line 5 ch 0
      selections: [
        {
          anchor: { line: 2, ch: 0 },
          head: { line: 5, ch: 0 },
        },
      ],
    });

    const up = operationPerformer.perform(
      (root) => new MoveListUp(root),
      editor,
    );
    expect(up.shouldUpdate).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "- Two",
        "  - Two child",
        "- Three",
        "- One",
        "  - One child",
        "- Four",
      ].join("\n"),
    );

    const down = operationPerformer.perform(
      (root) => new MoveListDown(root),
      editor,
    );
    expect(down.shouldUpdate).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "- One",
        "  - One child",
        "- Two",
        "  - Two child",
        "- Three",
        "- Four",
      ].join("\n"),
    );

    const down2 = operationPerformer.perform(
      (root) => new MoveListDown(root),
      editor,
    );
    expect(down2.shouldUpdate).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "- One",
        "  - One child",
        "- Four",
        "- Two",
        "  - Two child",
        "- Three",
      ].join("\n"),
    );
  });

  test("moves multiple selected items to a drag-and-drop target together", async () => {
    const { parser, operationPerformer } = await makeOutlinerHarness();
    const editor = makeMutableEditor({
      text: [
        "- Target",
        "- Alpha",
        "  - Alpha child",
        "- Beta",
        "- Gamma",
      ].join("\n"),
      selections: [
        {
          anchor: { line: 1, ch: 2 },
          head: { line: 3, ch: 6 },
        },
      ],
    });

    const root = parser.parse(editor, { line: 1, ch: 2 });
    const target = root.getChildren()[0];
    const selected = [root.getChildren()[1], root.getChildren()[2]];

    const res = operationPerformer.applyOperation(
      root,
      new MoveListToDifferentPosition(root, selected, target, "inside", "  "),
      editor,
    );

    expect(res.shouldUpdate).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "- Target",
        "  - Alpha",
        "    - Alpha child",
        "  - Beta",
        "- Gamma",
      ].join("\n"),
    );
  });

  test("folds and unfolds all selected top-level items across a multi-item selection", async () => {
    const { obsidianSettings, parser } = await makeOutlinerHarness();
    const commands = new Map<string, (e: never) => void>();
    const plugin = {
      addCommand: (cmd: { id: string; editorCallback: (e: never) => void }) => {
        commands.set(cmd.id, cmd.editorCallback);
      },
    } as unknown as Plugin;

    await new ListsFoldingCommands(plugin, obsidianSettings, parser).load();

    const editor = makeMutableEditor({
      text: [
        "- First",
        "  - First child",
        "- Second",
        "  - Second child",
        "- Third",
        "  - Third child",
      ].join("\n"),
      selections: [
        {
          anchor: { line: 0, ch: 2 },
          head: { line: 2, ch: 8 },
        },
      ],
    });

    commands.get("fold")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([0, 2]);

    commands.get("unfold")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([]);
  });
});
