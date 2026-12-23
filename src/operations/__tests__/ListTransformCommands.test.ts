import { Plugin } from "obsidian";

import {
  makeMutableEditor,
  makeOutlinerHarness,
} from "../../__testHelpers__/mutableEditor";
import { ListTransformCommands } from "../../features/ListTransformCommands";

jest.mock("obsidian", () => ({}), { virtual: true });

describe("SinkCompletedItems and CycleListType (public seam)", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, "window");
  });

  async function setupCommands(
    stickCursor:
      "never" | "bullet-only" | "bullet-and-checkbox" = "bullet-and-checkbox",
  ) {
    const harness = await makeOutlinerHarness();
    harness.settings.keepCursorWithinContent = stickCursor;
    const commands = new Map<string, (e: never) => void>();
    const plugin = {
      addCommand: (cmd: { id: string; editorCallback: (e: never) => void }) => {
        commands.set(cmd.id, cmd.editorCallback);
      },
    } as unknown as Plugin;

    await new ListTransformCommands(
      plugin,
      harness.settings,
      harness.operationPerformer,
    ).load();

    return { ...harness, commands };
  }

  test("sinks completed and cancelled sibling tasks (with notes and subtrees) to the bottom of the parent list", async () => {
    const { commands } = await setupCommands();
    const editor = makeMutableEditor({
      text: [
        "- Sprint Backlog",
        "  - [x] Setup CI",
        "    ci note",
        "    - Subtask done",
        "  - [ ] Build parser",
        "  - [-] Cancelled experiment",
        "  - [X] Initial audit",
        "  - [ ] Ship release",
      ].join("\n"),
      // Cursor on "Build parser"
      cursor: { line: 4, ch: 12 },
    });

    commands.get("sink-completed-items")(editor.rawEditor as never);

    expect(editor.getValue()).toBe(
      [
        "- Sprint Backlog",
        "  - [ ] Build parser",
        "  - [ ] Ship release",
        "  - [x] Setup CI",
        "    ci note",
        "    - Subtask done",
        "  - [-] Cancelled experiment",
        "  - [X] Initial audit",
      ].join("\n"),
    );
    expect(editor.getCursor()).toEqual({ line: 1, ch: 12 });
  });

  test("sinks completed direct children when cursor is on the parent item and renumbers ordered tasks", async () => {
    const { commands } = await setupCommands("never");
    const editor = makeMutableEditor({
      text: [
        "- Checklist",
        "  1. [x] First done",
        "  2. [ ] Second open",
        "  3. [ ] Third open",
      ].join("\n"),
      cursor: { line: 0, ch: 5 },
    });

    commands.get("sink-completed-items")(editor.rawEditor as never);

    expect(editor.getValue()).toBe(
      [
        "- Checklist",
        "  1. [ ] Second open",
        "  2. [ ] Third open",
        "  3. [x] First done",
      ].join("\n"),
    );
  });

  test("cycles single item through bullet -> numbered -> task -> bullet while preserving cursor offset in text", async () => {
    const { commands } = await setupCommands();
    const editor = makeMutableEditor({
      text: ["- Alpha", "- Beta", "- Gamma"].join("\n"),
      // Cursor between 'B' and 'eta' ("- B|eta" -> ch 3)
      cursor: { line: 1, ch: 3 },
    });

    // 1. Bullet -> Numbered
    commands.get("cycle-list-type")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      ["- Alpha", "1. Beta", "- Gamma"].join("\n"),
    );
    expect(editor.getCursor()).toEqual({ line: 1, ch: 4 });

    // 2. Numbered -> Task
    commands.get("cycle-list-type")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      ["- Alpha", "- [ ] Beta", "- Gamma"].join("\n"),
    );
    expect(editor.getCursor()).toEqual({ line: 1, ch: 7 });

    // 3. Task -> Bullet
    commands.get("cycle-list-type")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(["- Alpha", "- Beta", "- Gamma"].join("\n"));
    expect(editor.getCursor()).toEqual({ line: 1, ch: 3 });
  });

  test("cycles multiple selected items uniformly and auto-numbers consecutive ordered items", async () => {
    const { commands } = await setupCommands();
    const editor = makeMutableEditor({
      text: ["- First", "- Second", "  - Nested child", "- Third"].join("\n"),
      selections: [
        {
          anchor: { line: 0, ch: 2 },
          head: { line: 3, ch: 7 },
        },
      ],
    });

    // Bullet -> Numbered (nested child stays untouched, top siblings become 1., 2., 3.)
    commands.get("cycle-list-type")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      ["1. First", "2. Second", "  - Nested child", "3. Third"].join("\n"),
    );

    // Numbered -> Task
    commands.get("cycle-list-type")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      ["- [ ] First", "- [ ] Second", "  - Nested child", "- [ ] Third"].join(
        "\n",
      ),
    );

    // Task -> Bullet
    commands.get("cycle-list-type")(editor.rawEditor as never);
    expect(editor.getValue()).toBe(
      ["- First", "- Second", "  - Nested child", "- Third"].join("\n"),
    );
  });
});
