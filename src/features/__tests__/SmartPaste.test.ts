import { Plugin } from "obsidian";

import {
  makeMutableEditor,
  makeOutlinerHarness,
} from "../../__testHelpers__/mutableEditor";
import { SmartPaste } from "../SmartPaste";

jest.mock("obsidian", () => ({}), { virtual: true });

describe("SmartPaste indent-aware list subtree paste (public seam)", () => {
  test("rebases deeply indented copied bullets onto an empty nested bullet without creating double bullets", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness({ useTab: false, tabSize: 2 });
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );
    await feature.load();

    const editor = makeMutableEditor({
      text: ["- Root", "  - Section", "    - "].join("\n"),
      cursor: { line: 2, ch: 6 },
    });

    const clipboard = [
      "        - Copied parent",
      "            - Copied child",
      "                - Copied grandchild",
      "        - Copied sibling",
    ].join("\n");

    const handled = feature.pasteIntoEditor(editor, clipboard);

    expect(handled).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "- Root",
        "  - Section",
        "    - Copied parent",
        "      - Copied child",
        "        - Copied grandchild",
        "    - Copied sibling",
      ].join("\n"),
    );
    expect(editor.getCursor()).toEqual({ line: 5, ch: 20 });
  });

  test("reconstructs a progressive Select-All subtree (first line without bullet + indented children) onto an empty bullet", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness({ useTab: false, tabSize: 2 });
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );

    const editor = makeMutableEditor({
      text: ["- Destination", "  - "].join("\n"),
      cursor: { line: 1, ch: 4 },
    });

    // What Outliner's progressive Cmd+A selects on a subtree
    const clipboard = [
      "Topic",
      "    - Detail 1",
      "        - Sub-detail",
      "    - Detail 2",
    ].join("\n");

    const handled = feature.pasteIntoEditor(editor, clipboard);

    expect(handled).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "- Destination",
        "  - Topic",
        "    - Detail 1",
        "      - Sub-detail",
        "    - Detail 2",
      ].join("\n"),
    );
  });

  test("inserts pasted list items as siblings below when cursor is at the end of a non-empty leaf item and renumbers ordered lists", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness({ useTab: false, tabSize: 2 });
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );

    const editor = makeMutableEditor({
      text: ["1. First", "2. Last"].join("\n"),
      cursor: { line: 0, ch: 8 },
    });

    const handled = feature.pasteIntoEditor(
      editor,
      ["5. Inserted A", "  1. Sub A", "6. Inserted B"].join("\n"),
    );

    expect(handled).toBe(true);
    expect(editor.getValue()).toBe(
      [
        "1. First",
        "2. Inserted A",
        "  1. Sub A",
        "3. Inserted B",
        "4. Last",
      ].join("\n"),
    );
  });

  test("falls back to native paste for plain prose, code blocks, non-list lines, or when smartPaste is disabled", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness();
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );

    const listEditor = makeMutableEditor({
      text: "- Item ",
      cursor: { line: 0, ch: 7 },
    });
    expect(feature.pasteIntoEditor(listEditor, "plain inline text")).toBe(
      false,
    );
    expect(
      feature.pasteIntoEditor(listEditor, "Paragraph 1\n\nParagraph 2"),
    ).toBe(false);

    const codeBlockEditor = makeMutableEditor({
      text: ["- Code item", "  ```ts", "  const x = 1;"].join("\n"),
      cursor: { line: 2, ch: 14 },
    });
    expect(feature.pasteIntoEditor(codeBlockEditor, "- bullet in code")).toBe(
      false,
    );

    settings.smartPaste = false;
    const emptyBulletEditor = makeMutableEditor({
      text: "- ",
      cursor: { line: 0, ch: 2 },
    });
    expect(feature.pasteIntoEditor(emptyBulletEditor, "- Pasted")).toBe(false);
  });

  test("replaces full single-item content selection (e.g. Cmd+A once) instead of appending below", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness({ useTab: false, tabSize: 2 });
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );

    const editor = makeMutableEditor({
      text: ["  - Old item", "  - Keep sibling"].join("\n"),
      // Selection produced by SelectAllContent on "Old item"
      selections: [{ anchor: { line: 0, ch: 4 }, head: { line: 0, ch: 12 } }],
    });

    expect(
      feature.pasteIntoEditor(editor, ["- New A", "  - New A.1"].join("\n")),
    ).toBe(true);
    expect(editor.getValue()).toBe(
      ["  - New A", "    - New A.1", "  - Keep sibling"].join("\n"),
    );
  });

  test("inserts above without leaving an empty bullet or dropping checkbox when cursor is at content start", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness({ useTab: false, tabSize: 2 });
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );

    const editor = makeMutableEditor({
      text: "  - [ ] Existing task",
      // Cursor right after checkbox ("  - [ ] |Existing task" -> ch 8)
      cursor: { line: 0, ch: 8 },
    });

    expect(feature.pasteIntoEditor(editor, "- Pasted above")).toBe(true);
    expect(editor.getValue()).toBe(
      ["  - Pasted above", "  - [ ] Existing task"].join("\n"),
    );
  });

  test("falls back to native paste when multiline selection crosses outside the list into following prose", async () => {
    const { settings, obsidianSettings, parser, operationPerformer } =
      await makeOutlinerHarness();
    const plugin = { registerEditorExtension: jest.fn() } as unknown as Plugin;
    const feature = new SmartPaste(
      plugin,
      settings,
      obsidianSettings,
      parser,
      operationPerformer,
    );

    const initial = ["- Item 1", "- Item 2", "", "Following paragraph"].join(
      "\n",
    );
    const editor = makeMutableEditor({
      text: initial,
      selections: [{ anchor: { line: 0, ch: 2 }, head: { line: 3, ch: 9 } }],
    });

    expect(feature.pasteIntoEditor(editor, "- Replacement")).toBe(false);
    expect(editor.getValue()).toBe(initial);
  });
});
