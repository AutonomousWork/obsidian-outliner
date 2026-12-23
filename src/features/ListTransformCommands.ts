import { Plugin } from "obsidian";

import { Feature } from "./Feature";

import { MyEditor } from "../editor";
import { CycleListType } from "../operations/CycleListType";
import { SinkCompletedItems } from "../operations/SinkCompletedItems";
import { OperationPerformer } from "../services/OperationPerformer";
import { Settings } from "../services/Settings";
import { createEditorCallback } from "../utils/createEditorCallback";

export class ListTransformCommands implements Feature {
  constructor(
    private plugin: Plugin,
    private settings: Settings,
    private operationPerformer: OperationPerformer,
  ) {}

  async load() {
    this.plugin.addCommand({
      id: "sink-completed-items",
      icon: "list-checks",
      name: "Move completed tasks to bottom of list",
      editorCallback: createEditorCallback(this.sinkCompletedItems),
      hotkeys: [],
    });

    this.plugin.addCommand({
      id: "cycle-list-type",
      icon: "list-ordered",
      name: "Cycle list item type (bullet, numbered, task)",
      editorCallback: createEditorCallback(this.cycleListType),
      hotkeys: [],
    });
  }

  async unload() {}

  private sinkCompletedItems = (editor: MyEditor) => {
    const { shouldStopPropagation } = this.operationPerformer.perform(
      (root) => new SinkCompletedItems(root),
      editor,
    );

    return shouldStopPropagation;
  };

  private cycleListType = (editor: MyEditor) => {
    const stickCursorOutOfCheckbox =
      this.settings.keepCursorWithinContent === "bullet-and-checkbox";
    const { shouldStopPropagation } = this.operationPerformer.perform(
      (root) => new CycleListType(root, stickCursorOutOfCheckbox),
      editor,
    );

    return shouldStopPropagation;
  };
}
