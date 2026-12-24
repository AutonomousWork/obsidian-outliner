/* eslint-disable @typescript-eslint/no-explicit-any */
import { Settings } from "../../services/Settings";
import { BetterListsStyles } from "../BetterListsStyles";
import { VerticalLines } from "../VerticalLines";

jest.mock("obsidian", () => ({}), { virtual: true });

async function createLoadedSettings() {
  const settings = new Settings({
    loadData: async () => ({}) as any,
    saveData: async () => {},
  });
  await settings.load();
  return settings;
}

test.each(["better-list-styles", "vertical-lines"] as const)(
  "%s clears its interval on the same main window that created it",
  async (kind) => {
    jest.useFakeTimers();
    const mainWindow = {
      setInterval: jest.fn((callback: () => void, delay: number) =>
        setInterval(callback, delay),
      ),
      clearInterval: jest.fn((timer: ReturnType<typeof setInterval>) =>
        clearInterval(timer),
      ),
    };
    (globalThis as any).window = mainWindow;
    (globalThis as any).document = {
      body: {
        classList: {
          contains: () => false,
          add: jest.fn(),
          remove: jest.fn(),
        },
      },
    };
    try {
      const settings = await createLoadedSettings();
      settings.betterListsStyles = true;
      settings.verticalLines = true;
      const obsidianSettings = { isDefaultThemeEnabled: () => true } as any;
      const feature =
        kind === "better-list-styles"
          ? new BetterListsStyles(settings, obsidianSettings)
          : new VerticalLines(
              { registerEditorExtension: jest.fn() } as any,
              settings,
              obsidianSettings,
              {} as any,
            );
      await feature.load();
      expect(mainWindow.setInterval).toHaveBeenCalledWith(
        expect.any(Function),
        1000,
      );
      expect(jest.getTimerCount()).toBe(1);
      await feature.unload();
      expect(mainWindow.clearInterval).toHaveBeenCalledWith(
        mainWindow.setInterval.mock.results[0].value,
      );
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
      delete (globalThis as any).window;
      delete (globalThis as any).document;
    }
  },
);

test.each([
  ["better-list-styles", "outliner-plugin-better-lists"],
  ["vertical-lines", "outliner-plugin-vertical-lines"],
] as const)(
  "%s synchronizes its body class immediately on settings changes and unsubscribes on unload",
  async (kind, bodyClass) => {
    jest.useFakeTimers();
    const classes = new Set<string>();
    (globalThis as any).window = {
      setInterval: jest.fn((callback: () => void, delay: number) =>
        setInterval(callback, delay),
      ),
      clearInterval: jest.fn((timer: ReturnType<typeof setInterval>) =>
        clearInterval(timer),
      ),
    };
    (globalThis as any).document = {
      body: {
        classList: {
          contains: (cls: string) => classes.has(cls),
          add: (cls: string) => classes.add(cls),
          remove: (cls: string) => classes.delete(cls),
        },
      },
    };
    try {
      const settings = await createLoadedSettings();
      settings.betterListsStyles = false;
      settings.verticalLines = false;
      const obsidianSettings = { isDefaultThemeEnabled: () => true } as any;
      const feature =
        kind === "better-list-styles"
          ? new BetterListsStyles(settings, obsidianSettings)
          : new VerticalLines(
              { registerEditorExtension: jest.fn() } as any,
              settings,
              obsidianSettings,
              {} as any,
            );
      const setEnabled = (enabled: boolean) => {
        if (kind === "better-list-styles") {
          settings.betterListsStyles = enabled;
        } else {
          settings.verticalLines = enabled;
        }
      };

      await feature.load();
      expect(classes.has(bodyClass)).toBe(false);

      // Must update synchronously without waiting for the 1000ms interval tick.
      setEnabled(true);
      expect(classes.has(bodyClass)).toBe(true);

      setEnabled(false);
      expect(classes.has(bodyClass)).toBe(false);

      setEnabled(true);
      expect(classes.has(bodyClass)).toBe(true);

      await feature.unload();
      expect(classes.has(bodyClass)).toBe(false);

      setEnabled(true);
      expect(classes.has(bodyClass)).toBe(false);
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
      delete (globalThis as any).window;
      delete (globalThis as any).document;
    }
  },
);
