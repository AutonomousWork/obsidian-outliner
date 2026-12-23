import { Plugin } from "obsidian";

import {
  makeMutableEditor,
  makeOutlinerHarness,
} from "../../__testHelpers__/mutableEditor";
import { getEditorFromState } from "../../editor";
import {
  StickyOutlineHeader,
  computePinnedAncestors,
} from "../StickyOutlineHeader";

jest.mock("obsidian", () => ({}), { virtual: true });
jest.mock("../../editor", () => {
  const actual = jest.requireActual("../../editor");
  return {
    ...actual,
    getEditorFromState: jest.fn(),
  };
});

interface MockElement {
  ownerDocument: unknown;
  win: unknown;
  cls: string;
  text: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  children: MockElement[];
  listeners: Map<string, ((e: unknown) => void)[]>;
  createDiv(opts?: { cls?: string; text?: string }): MockElement;
  createSpan(opts?: { cls?: string; text?: string }): MockElement;
  setText(t: string): void;
  setCssStyles(s: Record<string, string>): void;
  show(): void;
  hide(): void;
  empty(): void;
  remove(): void;
  addEventListener(type: string, cb: (e: unknown) => void): void;
  removeEventListener(type: string, cb: (e: unknown) => void): void;
}

function makeMockElement(win: unknown): MockElement {
  const el: MockElement = {
    ownerDocument: { defaultView: win },
    win,
    cls: "",
    text: "",
    style: {},
    dataset: {},
    children: [],
    listeners: new Map(),
    createDiv(opts = {}) {
      const child = makeMockElement(win);
      child.cls = opts.cls ?? "";
      child.text = opts.text ?? "";
      el.children.push(child);
      return child;
    },
    createSpan(opts = {}) {
      const child = makeMockElement(win);
      child.cls = opts.cls ?? "";
      child.text = opts.text ?? "";
      el.children.push(child);
      return child;
    },
    setText(t: string) {
      el.text = t;
    },
    setCssStyles(s: Record<string, string>) {
      Object.assign(el.style, s);
    },
    show() {
      delete el.style.display;
    },
    hide() {
      el.style.display = "none";
    },
    empty() {
      el.children = [];
    },
    remove() {
      el.children = [];
    },
    addEventListener(type: string, cb: (e: unknown) => void) {
      const arr = el.listeners.get(type) ?? [];
      arr.push(cb);
      el.listeners.set(type, arr);
    },
    removeEventListener(type: string, cb: (e: unknown) => void) {
      const arr = el.listeners.get(type) ?? [];
      el.listeners.set(
        type,
        arr.filter((fn) => fn !== cb),
      );
    },
  };
  return el;
}

describe("StickyOutlineHeader pinned ancestor chain & ViewPlugin (public seam)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    Reflect.deleteProperty(globalThis, "window");
    jest.clearAllMocks();
  });

  const outline = [
    "- Q4 Roadmap", // 0
    "  - Mobile Sync", // 1
    "    - Conflict Resolution", // 2
    "      - Vector clock merge", // 3
    "      - Tombstone GC", // 4
    "  - Desktop Polish", // 5
  ].join("\n");

  test("computes ordered off-screen ancestor chain and respects ObsidianZoomPlugin zoom boundaries", async () => {
    const { parser } = await makeOutlinerHarness();
    const editor = makeMutableEditor({ text: outline });

    // At top of file (line 0): nothing is off-screen
    expect(computePinnedAncestors(editor, parser, 0)).toEqual([]);

    // Scrolled to line 4 ("Tombstone GC"): lines 0, 1, 2 are off-screen ancestors!
    const pinned = computePinnedAncestors(editor, parser, 4);
    expect(pinned.map((p) => ({ line: p.line, text: p.label }))).toEqual([
      { line: 0, text: "Q4 Roadmap" },
      { line: 1, text: "Mobile Sync" },
      { line: 2, text: "Conflict Resolution" },
    ]);

    // When zoomed into "Mobile Sync" (lines 1..4), "Q4 Roadmap" (line 0) is excluded!
    const zoomedEditor = makeMutableEditor({
      text: outline,
      zoomRange: {
        from: { line: 1, ch: 0 },
        to: { line: 4, ch: 20 },
      },
    });
    const zoomedPinned = computePinnedAncestors(zoomedEditor, parser, 4);
    expect(zoomedPinned.map((p) => ({ line: p.line, text: p.label }))).toEqual([
      { line: 1, text: "Mobile Sync" },
      { line: 2, text: "Conflict Resolution" },
    ]);
  });

  test("renders sticky ancestor rows on scroll, jumps cursor to clicked ancestor, hides when disabled, and cleans up timers/DOM", async () => {
    const { settings, parser } = await makeOutlinerHarness();
    const editor = makeMutableEditor({ text: outline });
    jest.mocked(getEditorFromState).mockReturnValue(editor);

    let registeredExt: {
      create: (v: unknown) => {
        update: (u: unknown) => void;
        destroy: () => void;
      };
    } | null = null;
    const plugin = {
      registerEditorExtension: (ext: never) => {
        registeredExt = ext;
      },
    } as unknown as Plugin;

    const feature = new StickyOutlineHeader(plugin, settings, parser);
    await feature.load();

    const win = {
      setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    };
    const dom = makeMockElement(win);
    const scrollDOM = makeMockElement(win);
    Object.assign(scrollDOM, { scrollTop: 80 });

    const view = {
      state: {},
      dom,
      scrollDOM,
      viewport: { from: 0, to: outline.length },
      visibleRanges: [{ from: 0, to: outline.length }],
      lineBlockAtHeight: (height: number) => {
        const line = Math.min(5, Math.floor(height / 20));
        return { from: editor.posToOffset({ line, ch: 0 }) };
      },
      focus: jest.fn(),
      dispatch: jest.fn(),
    };

    const pluginVal = registeredExt.create(view);
    jest.advanceTimersByTime(0);

    const headerEl = dom.children[0];
    expect(headerEl.cls).toBe("outliner-plugin-sticky-header");
    expect(headerEl.style.display).toBeUndefined();
    expect(headerEl.children).toHaveLength(3);

    // Click the second row ("Mobile Sync" at line 1) -> moves cursor to line 1 content start
    const clickHandlers = headerEl.children[1].listeners.get("mousedown") ?? [];
    expect(clickHandlers).toHaveLength(1);
    clickHandlers[0]({ preventDefault: jest.fn(), stopPropagation: jest.fn() });
    expect(editor.getCursor()).toEqual({ line: 1, ch: 4 });
    expect(view.focus).toHaveBeenCalledTimes(1);
    expect(view.dispatch).toHaveBeenCalledTimes(1);

    // Disabling stickyOutlineHeader hides the header immediately
    settings.stickyOutlineHeader = false;
    jest.advanceTimersByTime(0);
    expect(headerEl.style.display).toBe("none");

    pluginVal.destroy();
    await feature.unload();
    expect(jest.getTimerCount()).toBe(0);
  });

  test("accounts for inline title / properties above view.documentTop before pinning ancestors", async () => {
    const { settings, parser } = await makeOutlinerHarness();
    const editor = makeMutableEditor({ text: outline });
    jest.mocked(getEditorFromState).mockReturnValue(editor);

    let registeredExt: {
      create: (v: unknown) => {
        update: (u: unknown) => void;
        destroy: () => void;
      };
    } | null = null;
    const plugin = {
      registerEditorExtension: (ext: never) => {
        registeredExt = ext;
      },
    } as unknown as Plugin;

    const feature = new StickyOutlineHeader(plugin, settings, parser);
    await feature.load();

    const win = {
      setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    };
    const dom = makeMockElement(win);
    const scrollDOM = makeMockElement(win);
    // Scrolled 100px into inline title, but documentTop (220) is STILL below scroller top (100)!
    let documentTop = 220;
    Object.assign(scrollDOM, {
      scrollTop: 100,
      getBoundingClientRect: () => ({ top: 100 }),
    });

    const view = {
      state: {},
      dom,
      scrollDOM,
      get documentTop() {
        return documentTop;
      },
      viewport: { from: 0, to: outline.length },
      visibleRanges: [{ from: 0, to: outline.length }],
      lineBlockAtHeight: (height: number) => {
        const line = Math.min(5, Math.floor(height / 20));
        return { from: editor.posToOffset({ line, ch: 0 }) };
      },
      focus: jest.fn(),
      dispatch: jest.fn(),
    };

    const pluginVal = registeredExt.create(view);
    jest.advanceTimersByTime(0);

    const headerEl = dom.children[0];
    // Line 0 has NOT scrolled past the top of scrollDOM yet, so nothing should be pinned!
    expect(headerEl.style.display).toBe("none");

    // Now line 0 scrolls 60px above scrollDOM top (scrollerTop=100, documentTop=40 -> 60px into doc = line 3)
    documentTop = 40;
    pluginVal.update({ viewportChanged: true });
    jest.advanceTimersByTime(0);
    expect(headerEl.style.display).toBeUndefined();
    expect(headerEl.children).toHaveLength(3);

    pluginVal.destroy();
    await feature.unload();
  });

  test("ignores a retained cursor range above viewport.from when falling back to visibleRanges", async () => {
    const { settings, parser } = await makeOutlinerHarness();
    const editor = makeMutableEditor({ text: outline });
    jest.mocked(getEditorFromState).mockReturnValue(editor);

    let registeredExt: {
      create: (v: unknown) => {
        update: (u: unknown) => void;
        destroy: () => void;
      };
    } | null = null;
    const plugin = {
      registerEditorExtension: (ext: never) => {
        registeredExt = ext;
      },
    } as unknown as Plugin;

    const feature = new StickyOutlineHeader(plugin, settings, parser);
    await feature.load();

    const win = {
      setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    };
    const dom = makeMockElement(win);
    const scrollDOM = makeMockElement(win);
    const line4Start = editor.posToOffset({ line: 4, ch: 0 });
    const line0End = editor.posToOffset({ line: 0, ch: 12 });

    // Without lineBlockAtHeight, fallback reads visibleRanges + viewport:
    // line 0 is retained solely because the cursor sits on line 0 while the viewport is at line 4.
    const view = {
      state: {},
      dom,
      scrollDOM,
      viewport: { from: line4Start, to: outline.length },
      visibleRanges: [
        { from: 0, to: line0End },
        { from: line4Start, to: outline.length },
      ],
      focus: jest.fn(),
      dispatch: jest.fn(),
    };

    const pluginVal = registeredExt.create(view);
    jest.advanceTimersByTime(0);

    const headerEl = dom.children[0];
    expect(headerEl.style.display).toBeUndefined();
    expect(headerEl.children).toHaveLength(3);

    pluginVal.destroy();
    await feature.unload();
  });
});
