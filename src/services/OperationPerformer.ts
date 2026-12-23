import { ChangesApplicator } from "./ChangesApplicator";
import { Parser } from "./Parser";

import { MyEditor } from "../editor";
import { Operation } from "../operations/Operation";
import { Root, maxPos, minPos } from "../root";

export class OperationPerformer {
  constructor(
    private parser: Parser,
    private changesApplicator: ChangesApplicator,
  ) {}

  applyOperation(root: Root, op: Operation, editor: MyEditor) {
    const prevRoot = root.clone();

    op.perform();

    if (op.shouldUpdate()) {
      this.changesApplicator.apply(editor, prevRoot, root);
    }

    return {
      shouldUpdate: op.shouldUpdate(),
      shouldStopPropagation: op.shouldStopPropagation(),
    };
  }

  perform(
    cb: (root: Root) => Operation,
    editor: MyEditor,
    cursor = editor.getCursor(),
  ) {
    let root = this.parser.parse(editor, cursor);

    if (!root) {
      const selections = editor.listSelections();
      if (selections.length === 1) {
        const from = minPos(selections[0].anchor, selections[0].head);
        const to = maxPos(selections[0].anchor, selections[0].head);
        if (to.ch === 0 && to.line > from.line) {
          root = this.parser.parse(editor, { line: to.line - 1, ch: 0 });
        }
      }
    }

    if (!root) {
      return { shouldUpdate: false, shouldStopPropagation: false };
    }

    const op = cb(root);

    return this.applyOperation(root, op, editor);
  }
}
