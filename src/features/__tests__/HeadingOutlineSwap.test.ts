import { Plugin } from "obsidian";

import { EditorState } from "@codemirror/state";

import {
  makeMutableEditor,
  makeOutlinerHarness,
} from "../../__testHelpers__/mutableEditor";
import {
  HeadingOutlineSwap,
  computeHeadingIndentDecorations,
} from "../HeadingOutlineSwap";

jest.mock("obsidian", () => ({}), { virtual: true });

describe("HeadingOutlineSwap bullet <-> heading fast-swap & visual indent (public seam)", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        body: {
          classList: {
            add: jest.fn(),
            remove: jest.fn(),
            contains: () => false,
          },
        },
      },
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });

  async function setupHeadingSwap() {
    const harness = await makeOutlinerHarness({ useTab: false, tabSize: 2 });
    const commands = new Map<string, (e: never) => void>();
    const extensions: unknown[] = [];
    const plugin = {
      app: {
        workspace: {
          containerEl: { ownerDocument: document },
          iterateAllLeaves: jest.fn(),
          on: jest.fn(),
        },
      },
      addCommand: (cmd: { id: string; editorCallback: (e: never) => void }) => {
        commands.set(cmd.id, cmd.editorCallback);
      },
      registerEditorExtension: (ext: unknown) => {
        extensions.push(ext);
      },
      registerEvent: jest.fn(),
    } as unknown as Plugin;

    const feature = new HeadingOutlineSwap(
      plugin,
      harness.settings,
      harness.obsidianSettings,
      harness.parser,
    );
    await feature.load();

    return { ...harness, commands, extensions, feature };
  }

  test("toggles a bullet with children into a column-0 CommonMark heading (outdenting children) and round-trips back to the original nested list", async () => {
    const { commands } = await setupHeadingSwap();
    const original = [
      "# Project Spec",
      "",
      "- Storage Layer",
      "  - SQLite backend",
      "    - WAL mode",
      "  - Indexer",
    ].join("\n");

    const editor = makeMutableEditor({
      text: original,
      // Cursor on "- Storage| Layer"
      cursor: { line: 2, ch: 9 },
    });

    // Promote bullet -> "## Storage Layer" (H2 because "# Project Spec" is H1 above)
    commands.get("toggle-bullet-heading")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      [
        "# Project Spec",
        "",
        "## Storage Layer",
        "- SQLite backend",
        "  - WAL mode",
        "- Indexer",
      ].join("\n"),
    );
    // Cursor stays right after "Storage" ("## Storage| Layer" -> ch 10)
    expect(editor.getCursor()).toEqual({ line: 2, ch: 10 });

    // Toggle again -> restores "- Storage Layer" and re-indents child bullets!
    commands.get("toggle-bullet-heading")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(original);
    expect(editor.getCursor()).toEqual({ line: 2, ch: 9 });
  });

  test("promotes and demotes heading levels (H1..H6) and demotes H6 back into a bullet", async () => {
    const { commands } = await setupHeadingSwap();
    const editor = makeMutableEditor({
      text: ["### Section", "- Item 1"].join("\n"),
      cursor: { line: 0, ch: 7 },
    });

    commands.get("promote-heading-level")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(["## Section", "- Item 1"].join("\n"));
    expect(editor.getCursor()).toEqual({ line: 0, ch: 6 });

    commands.get("promote-heading-level")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(["# Section", "- Item 1"].join("\n"));

    // Already H1 -> stays H1
    commands.get("promote-heading-level")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(["# Section", "- Item 1"].join("\n"));

    // Demote down to H6, then one more demote turns it back into a bullet with indented child!
    for (let level = 2; level <= 6; level++) {
      commands.get("demote-heading-level")(editor.rawEditor as never);
      expect(editor.getLine(0)).toBe(`${"#".repeat(level)} Section`);
    }

    commands.get("demote-heading-level")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(["- Section", "  - Item 1"].join("\n"));
  });

  test("batch-promotes structural outline branches to headings while keeping leaf bullets at column 0, and collapses sections back to nested bullets", async () => {
    const { commands } = await setupHeadingSwap();
    const outline = [
      "- Architecture",
      "  - Storage Layer",
      "    - SQLite backend",
      "    - WAL mode",
      "  - Sync Engine",
      "    - CRDT merge",
      "- Roadmap",
      "  - Ship v1",
      "  - Ship v2",
    ].join("\n");

    const editor = makeMutableEditor({
      text: outline,
      cursor: { line: 0, ch: 3 },
    });

    commands.get("promote-outline-to-headings")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      [
        "# Architecture",
        "## Storage Layer",
        "- SQLite backend",
        "- WAL mode",
        "## Sync Engine",
        "- CRDT merge",
        "# Roadmap",
        "- Ship v1",
        "- Ship v2",
      ].join("\n"),
    );

    // Select across both top sections (or collapse first section, then second section)
    editor.setSelections([
      { anchor: { line: 0, ch: 2 }, head: { line: 0, ch: 2 } },
    ]);
    commands.get("collapse-section-to-bullets")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      [
        "- Architecture",
        "  - Storage Layer",
        "    - SQLite backend",
        "    - WAL mode",
        "  - Sync Engine",
        "    - CRDT merge",
        "# Roadmap",
        "- Ship v1",
        "- Ship v2",
      ].join("\n"),
    );

    editor.setSelections([
      { anchor: { line: 6, ch: 2 }, head: { line: 6, ch: 2 } },
    ]);
    commands.get("collapse-section-to-bullets")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(outline);
  });

  test("computes visual heading indent decorations for H2..H6 while ignoring H1 and # comments inside fenced code blocks", () => {
    const doc = [
      "# Top Title",
      "## H2 Section",
      "### H3 Subsection",
      "```python",
      "## not a heading inside code fence",
      "```",
      "#### H4 Deep",
    ].join("\n");
    const state = EditorState.create({ doc });
    const entries = computeHeadingIndentDecorations(state, [
      { from: 0, to: doc.length },
    ]);

    expect(entries).toEqual([
      {
        line: 1,
        level: 2,
        cls: "outliner-plugin-heading-indent outliner-plugin-heading-h2",
      },
      {
        line: 2,
        level: 3,
        cls: "outliner-plugin-heading-indent outliner-plugin-heading-h3",
      },
      {
        line: 6,
        level: 4,
        cls: "outliner-plugin-heading-indent outliner-plugin-heading-h4",
      },
    ]);
  });

  test("promoting a 4-space nested bullet keeps trailing nested and top-level siblings parseable without creating code blocks", async () => {
    const harness = await makeOutlinerHarness({ useTab: false, tabSize: 4 });
    const commands = new Map<string, (e: never) => void>();
    const plugin = {
      app: { workspace: { containerEl: { ownerDocument: document } } },
      addCommand: (cmd: { id: string; editorCallback: (e: never) => void }) => {
        commands.set(cmd.id, cmd.editorCallback);
      },
      registerEditorExtension: jest.fn(),
    } as unknown as Plugin;
    await new HeadingOutlineSwap(
      plugin,
      harness.settings,
      harness.obsidianSettings,
      harness.parser,
    ).load();

    const editor = makeMutableEditor({
      text: [
        "- Top",
        "    - First",
        "    - Second",
        "      note line",
        "    - Third",
        "        - Third child",
        "- After top",
      ].join("\n"),
      // Cursor on continuation note line "      no|te line" (ch 8)
      cursor: { line: 3, ch: 8 },
    });

    commands.get("toggle-bullet-heading")(editor.rawEditor as never);

    expect(editor.getValue()).toBe(
      [
        "- Top",
        "    - First",
        "## Second",
        "note line",
        "",
        "- Third",
        "    - Third child",
        "- After top",
      ].join("\n"),
    );
    // Note indent ("      ", len 6) was stripped, so ch 8 -> ch 2 ("no|te line")
    expect(editor.getCursor()).toEqual({ line: 3, ch: 2 });
    // Both "- Third" and "- After top" remain parseable by Outliner's Parser!
    expect(harness.parser.parse(editor, { line: 5, ch: 2 })).not.toBeNull();
    expect(harness.parser.parse(editor, { line: 7, ch: 2 })).not.toBeNull();
  });

  test("collapse-section-to-bullets preserves internal indentation of fenced code blocks", async () => {
    const { commands, parser } = await setupHeadingSwap();
    const editor = makeMutableEditor({
      text: [
        "# Architecture",
        "",
        "```ts",
        "function sync() {",
        "  if (ok) {",
        "    return true;",
        "  }",
        "}",
        "```",
      ].join("\n"),
      cursor: { line: 0, ch: 3 },
    });

    commands.get("collapse-section-to-bullets")(editor.rawEditor as never);

    expect(editor.getValue()).toBe(
      [
        "- Architecture",
        "  ```ts",
        "  function sync() {",
        "    if (ok) {",
        "      return true;",
        "    }",
        "  }",
        "  ```",
      ].join("\n"),
    );
    expect(parser.parse(editor, { line: 0, ch: 2 })).not.toBeNull();
  });

  test("manages visual heading body class across popout window-open, window-close, and unload", async () => {
    const harness = await makeOutlinerHarness();
    const handlers = new Map<
      string,
      (ww: { doc: Document }, w: Window) => void
    >();
    const makeDoc = () => {
      const classes = new Set<string>();
      return {
        classes,
        doc: {
          body: {
            classList: {
              add: (c: string) => classes.add(c),
              remove: (c: string) => classes.delete(c),
              contains: (c: string) => classes.has(c),
            },
          },
        } as unknown as Document,
      };
    };
    const main = makeDoc();
    const popout = makeDoc();

    const plugin = {
      app: {
        workspace: {
          containerEl: { ownerDocument: main.doc },
          iterateAllLeaves: jest.fn(),
          on: (
            event: string,
            cb: (ww: { doc: Document }, w: Window) => void,
          ) => {
            handlers.set(event, cb);
            return {};
          },
        },
      },
      addCommand: jest.fn(),
      registerEditorExtension: jest.fn(),
      registerEvent: jest.fn(),
    } as unknown as Plugin;

    const feature = new HeadingOutlineSwap(
      plugin,
      harness.settings,
      harness.obsidianSettings,
      harness.parser,
    );
    await feature.load();

    expect(main.classes.has("outliner-plugin-visual-heading-indent")).toBe(
      true,
    );
    handlers.get("window-open")?.({ doc: popout.doc }, {} as Window);
    expect(popout.classes.has("outliner-plugin-visual-heading-indent")).toBe(
      true,
    );

    harness.settings.visuallyIndentHeadings = false;
    expect(main.classes.has("outliner-plugin-visual-heading-indent")).toBe(
      false,
    );
    expect(popout.classes.has("outliner-plugin-visual-heading-indent")).toBe(
      false,
    );

    harness.settings.visuallyIndentHeadings = true;
    handlers.get("window-close")?.({ doc: popout.doc }, {} as Window);
    expect(popout.classes.has("outliner-plugin-visual-heading-indent")).toBe(
      false,
    );

    await feature.unload();
    expect(main.classes.has("outliner-plugin-visual-heading-indent")).toBe(
      false,
    );
  });
});
