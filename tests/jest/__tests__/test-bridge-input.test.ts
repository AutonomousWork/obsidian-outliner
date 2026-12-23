import Bridge from "../../../src/ObsidianOutlinerPluginWithTests";

jest.mock("obsidian", () => ({ MarkdownView: class {}, Modal: class {} }), {
  virtual: true,
});
jest.mock("../../../src/ObsidianOutlinerPlugin", () => ({
  __esModule: true,
  default: class {},
}));
jest.mock("../../../src/editor", () => ({
  MyEditor: jest.fn().mockImplementation((editor) => ({
    view: editor.cm,
    getValue: () => editor.getValue?.() ?? "",
    setValue: (v: string) => editor.setValue?.(v),
  })),
}));

// A real cancelable Event with the modern keyboard fields supplied by the
// selected document's constructor. No compatibility keyboard properties.
class TestKeyboardEvent extends Event {
  constructor(type: string, init: KeyboardEventInit) {
    const { bubbles, cancelable, ...keys } = init;
    super(type, { bubbles, cancelable });
    Object.assign(this, keys);
  }
}

function fixture(popout = false) {
  const mainDocument = {};
  const doc = {
    documentElement: { dataset: {} },
    defaultView: { KeyboardEvent: TestKeyboardEvent, focus: jest.fn() },
  };
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: popout ? mainDocument : doc,
  });
  const view = {
    dom: { ownerDocument: doc, isConnected: true },
    focus: jest.fn(),
  };
  const editor = { view, triggerOnKeyDown: jest.fn() };
  const bridge = Object.create(Bridge.prototype) as Bridge;
  Object.assign(bridge, { editor });
  return { bridge, doc, view, editor };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "document");
});

describe("test bridge modern keyboard events", () => {
  test.each([
    ["Enter", "Enter", "Enter", {}],
    ["Shift-ArrowDown", "ArrowDown", "ArrowDown", { shiftKey: true }],
    ["Ctrl-KeyA", "a", "KeyA", { ctrlKey: true }],
    ["Cmd-Alt-KeyZ", "z", "KeyZ", { metaKey: true, altKey: true }],
  ])("%s reaches the CodeMirror editor scope", (keys, key, code, modifiers) => {
    const { bridge, editor } = fixture(true);
    bridge.simulateKeydown(keys);
    expect(editor.triggerOnKeyDown).toHaveBeenCalledTimes(1);
    const event = editor.triggerOnKeyDown.mock.calls[0][0];
    expect(event).toBeInstanceOf(TestKeyboardEvent);
    expect(event).toMatchObject({
      key,
      code,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    });
    event.preventDefault();
    expect(event.defaultPrevented).toBe(true);
  });

  test("rejects unknown keys before invoking the editor", () => {
    const { bridge, editor } = fixture();
    expect(() => bridge.simulateKeydown("KeyQ")).toThrow("Unknown key: KeyQ");
    expect(editor.triggerOnKeyDown).not.toHaveBeenCalled();
  });

  test.each([false, true])(
    "native input focuses and marks selected popout=%s",
    (popout) => {
      const { bridge, doc, view } = fixture(popout);
      const window = popout ? "popout" : "main";
      expect(bridge.getNativeInputTarget()).toEqual({ window });
      expect(doc.documentElement.dataset).toEqual({
        outlinerTestWindow: window,
      });
      expect(doc.defaultView.focus).toHaveBeenCalledTimes(1);
      expect(view.focus).toHaveBeenCalledTimes(1);
    },
  );
});

describe("test editor preparation", () => {
  test("opens a supported leaf and waits for the matching Markdown editor", async () => {
    const { bridge, view } = fixture();
    const file = { path: "test.md" };
    const leaf = { openFile: jest.fn().mockResolvedValue(undefined) };
    const workspace = {
      getLeaf: jest.fn().mockReturnValue(leaf),
      getActiveViewOfType: jest
        .fn()
        .mockReturnValueOnce(null)
        .mockReturnValue({ leaf, file, editor: { cm: view } }),
    };
    const vault = { getMarkdownFiles: () => [file] };
    Object.assign(bridge, { app: { workspace, vault } });
    jest.spyOn(bridge, "wait").mockResolvedValue(undefined);
    await bridge.prepareForTests();
    expect(workspace.getLeaf).toHaveBeenCalledWith(false);
    expect(leaf.openFile).toHaveBeenCalledWith(file, { active: true });
    expect(workspace.getActiveViewOfType).toHaveBeenCalledTimes(2);
    expect(view.focus).toHaveBeenCalledTimes(1);
  });

  test("reports an explicit readiness error instead of dereferencing a missing view", async () => {
    const { bridge } = fixture();
    const file = { path: "test.md" };
    const workspace = {
      getLeaf: () => ({ openFile: jest.fn().mockResolvedValue(undefined) }),
      getActiveViewOfType: (): null => null,
    };
    Object.assign(bridge, {
      app: { workspace, vault: { getMarkdownFiles: () => [file] } },
    });
    const now = jest
      .spyOn(Date, "now")
      .mockReturnValueOnce(0)
      .mockReturnValue(10001);
    jest.spyOn(bridge, "wait").mockResolvedValue(undefined);
    try {
      await expect(bridge.prepareForTests()).rejects.toThrow(
        "Test Markdown editor did not become ready after opening test.md",
      );
    } finally {
      now.mockRestore();
    }
  });
});

describe("drop invalidation editor synchronization", () => {
  const originalWebSocket = globalThis.WebSocket;

  afterEach(() => {
    Object.assign(globalThis, { WebSocket: originalWebSocket });
  });

  test("flushes pending saves before split open, on delayed external sync, and before leaf detach", async () => {
    const { bridge, doc, view: sourceCm } = fixture();
    Object.assign(doc, {
      body: {},
      querySelectorAll: (): unknown[] => [],
    });
    Object.assign(doc.defaultView, {
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });

    const events: string[] = [];
    const file = { path: "test.md" };
    let diskText = "- stale from previous case";
    let sourceText = "- one\n  - two\n- three";
    let secondaryText = "";
    let secondaryDirty = false;

    const sourceEditor = {
      cm: sourceCm,
      getValue: () => sourceText,
      setValue: (v: string) => {
        sourceText = v;
      },
    };
    const sourceMarkdownView = {
      file,
      editor: sourceEditor,
      save: jest.fn(async () => {
        events.push("source:save");
        diskText = sourceText;
      }),
    };
    const sourceLeaf = { view: sourceMarkdownView };

    const secondaryCm = {
      dom: {
        ownerDocument: doc,
        isConnected: true,
        getBoundingClientRect: () => ({ width: 400 }),
      },
      focus: jest.fn(),
    };
    const secondaryEditor = {
      cm: secondaryCm,
      getValue: () => secondaryText,
      setValue: (v: string) => {
        events.push("secondary:setValue");
        secondaryText = v;
        secondaryDirty = true;
      },
    };
    const secondaryMarkdownView = {
      file,
      editor: secondaryEditor,
      save: jest.fn(async () => {
        events.push("secondary:save");
        diskText = secondaryText;
        sourceText = diskText;
        secondaryDirty = false;
      }),
    };
    let secondaryDirtyAtDetach: boolean | null = null;
    const secondaryLeaf = {
      view: secondaryMarkdownView,
      openFile: jest.fn(async () => {
        events.push("secondary:openFile");
        secondaryText = diskText;
      }),
      detach: jest.fn(() => {
        events.push("secondary:detach");
        secondaryDirtyAtDetach = secondaryDirty;
      }),
    };

    const workspace = {
      iterateAllLeaves: (cb: (leaf: unknown) => void) => cb(sourceLeaf),
      setActiveLeaf: jest.fn(),
      getLeaf: jest.fn(() => secondaryLeaf),
    };
    const dndState = {
      dropVariant: { whereToMove: "before" as const },
      context: { document: doc },
      root: { getContentStart: () => ({ line: 0, ch: 0 }) },
      editor: {
        view: sourceCm,
        getValue: () => sourceText,
      },
    };
    const dndFeature = {
      contextsByDocument: new Map([[doc, {}]]),
      preStart: null as null,
      state: dndState,
      parser: { parse: jest.fn((): null => null) },
    };

    let onMessage: ((event: { data: string }) => void) | undefined;
    const sent: string[] = [];
    const socket = {
      close: jest.fn(),
      send: jest.fn((payload: string) => sent.push(payload)),
      addEventListener: jest.fn(
        (type: string, handler: (event: { data: string }) => void) => {
          if (type === "message") onMessage = handler;
        },
      ),
    };
    Object.assign(globalThis, { WebSocket: jest.fn(() => socket) });

    Object.assign(bridge, {
      app: { workspace },
      editor: {
        view: sourceCm,
        getValue: () => sourceText,
        setValue: (v: string) => {
          sourceText = v;
        },
      },
      features: [dndFeature],
      register: jest.fn(),
    });
    jest.spyOn(bridge, "prepareForTests").mockResolvedValue(undefined);
    jest.spyOn(bridge, "wait").mockResolvedValue(undefined);

    await bridge.connect();
    expect(onMessage).toBeDefined();

    const rpc = async (id: number, type: string, data?: unknown) => {
      const beforeCount = sent.length;
      onMessage({ data: JSON.stringify({ id, type, data }) });
      for (let tick = 0; tick < 50 && sent.length === beforeCount; tick++) {
        await Promise.resolve();
      }
      return JSON.parse(sent[sent.length - 1]);
    };

    const opened = await rpc(1, "openDropInvalidationEditor");
    expect(opened).toEqual({ id: 1, data: true });
    expect(events.slice(0, 2)).toEqual(["source:save", "secondary:openFile"]);
    expect(secondaryText).toBe("- one\n  - two\n- three");

    const invalidText = "- one\n  - two\n\t- mixed indentation\n- three";
    const replaced = await rpc(
      2,
      "replaceFromDropInvalidationEditor",
      invalidText,
    );
    expect(replaced).toEqual({
      id: 2,
      data: {
        value: invalidText,
        rootStart: { line: 0, ch: 0 },
        parsed: false,
      },
    });

    // Simulate post-drop edit that leaves dirty state before teardown
    secondaryDirty = true;
    const closed = await rpc(3, "closeDropInvalidationEditor");
    expect(closed).toEqual({ id: 3 });
    expect(secondaryDirtyAtDetach).toBe(false);
    expect(events.slice(-3)).toEqual([
      "secondary:save",
      "secondary:detach",
      "source:save",
    ]);
  });
});
