import { Plugin } from "obsidian";

import {
  makeMutableEditor,
  makeOutlinerHarness,
} from "../../__testHelpers__/mutableEditor";
import { ListsFoldingCommands } from "../ListsFoldingCommands";

jest.mock("obsidian", () => ({ Notice: jest.fn() }), { virtual: true });

describe("Accordion branch focus and depth folding commands (public seam)", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, "window");
  });

  async function setupFolding() {
    const harness = await makeOutlinerHarness();
    const commands = new Map<string, (e: never) => void>();
    const plugin = {
      addCommand: (cmd: { id: string; editorCallback: (e: never) => void }) => {
        commands.set(cmd.id, cmd.editorCallback);
      },
    } as unknown as Plugin;

    await new ListsFoldingCommands(
      plugin,
      harness.obsidianSettings,
      harness.parser,
    ).load();

    return { ...harness, commands };
  }

  const deepOutline = [
    "- Section 1", // 0
    "  - Topic A", // 1
    "    - Item A1", // 2
    "      - Leaf A1a", // 3
    "    - Item A2", // 4
    "      - Leaf A2a", // 5
    "  - Topic B", // 6
    "    - Item B1", // 7
    "- Section 2", // 8
    "  - Topic C", // 9
    "    - Item C1", // 10
  ].join("\n");

  test("focus-current-branch unfolds active ancestor path + active item while folding all sibling branches", async () => {
    const { commands } = await setupFolding();
    const editor = makeMutableEditor({
      text: deepOutline,
      // Cursor on Item A1 (line 2)
      cursor: { line: 2, ch: 8 },
    });

    commands.get("focus-current-branch")(editor.rawEditor as never);

    // Off-path foldable branches: Item A2 (4), Topic B (6), Section 2 (8)
    // Active path: Section 1 (0), Topic A (1), Item A1 (2) remain unfolded!
    expect(editor.getAllFoldedLines()).toContain(4);
    expect(editor.getAllFoldedLines()).toContain(6);
    expect(editor.getAllFoldedLines()).toContain(8);
    expect(editor.getAllFoldedLines()).not.toContain(0);
    expect(editor.getAllFoldedLines()).not.toContain(1);
    expect(editor.getAllFoldedLines()).not.toContain(2);
  });

  test("fold-subtree-recursively folds parent and every nested foldable descendant bottom-up, and unfold-subtree-recursively opens all", async () => {
    const { commands } = await setupFolding();
    const editor = makeMutableEditor({
      text: deepOutline,
      // Cursor on Section 1 (line 0)
      cursor: { line: 0, ch: 4 },
    });

    commands.get("fold-subtree-recursively")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([0, 1, 2, 4, 6]);

    // Normal single-level unfold on Section 1 opens ONLY line 0, keeping children folded!
    commands.get("unfold")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([1, 2, 4, 6]);

    // Recursive unfold opens all nested descendants of Section 1
    commands.get("unfold-subtree-recursively")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([]);
  });

  test("unfold-subtree-next-level progressively reveals strictly one deeper level per invocation, even from a single top fold", async () => {
    const { commands } = await setupFolding();
    const editor = makeMutableEditor({
      text: deepOutline,
      cursor: { line: 0, ch: 4 },
      // Only top parent (line 0) was folded via Cmd+Up while children were open
      folds: [0],
    });

    expect(editor.getAllFoldedLines()).toEqual([0]);

    // 1st press: opens Section 1 (0), folds direct foldable children Topic A (1) and Topic B (6)
    commands.get("unfold-subtree-next-level")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([1, 6]);

    // 2nd press: opens Topic A (1) and Topic B (6), folds next-level foldable children Item A1 (2) and Item A2 (4) (Item B1 is a leaf)
    commands.get("unfold-subtree-next-level")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([2, 4]);

    // 3rd press: opens Item A1 (2) and Item A2 (4); their children are leaves so nothing remains folded
    commands.get("unfold-subtree-next-level")(editor.rawEditor as never);
    expect(editor.getAllFoldedLines()).toEqual([]);
  });
});
