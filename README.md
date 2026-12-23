# Obsidian Outliner

![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/AutonomousWork/obsidian-outliner/build.yml?style=for-the-badge&branch=main)
![GitHub release (latest SemVer)](https://img.shields.io/github/v/release/vslinko/obsidian-outliner?style=for-the-badge&sort=semver)

**Work with your lists like in Workflowy or RoamResearch**

Compatible with [Obsidian Zoom plugin](https://github.com/vslinko/obsidian-zoom).

> **Note:** This repository (`AutonomousWork/obsidian-outliner`) builds on [`vslinko/obsidian-outliner`](https://github.com/vslinko/obsidian-outliner) with additional outlining commands and editor extensions: fast bullet/heading swapping with visual heading indentation, sticky ancestor headers while scrolling, multi-item subtree operations, indent-aware list paste, branch-focus and recursive depth folding, completed-task sorting, and list-type cycling.

## Demo

![Demo](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/demos/demo1.gif)

## How to install

### Build and install from this fork

1. Clone the repository and build the production bundle (Node 20+):

```bash
npm ci
npm run build
```

2. Copy `dist/main.js` (renamed to `main.js`), `manifest.json`, and `styles.css` into your vault's plugin directory:

```bash
mkdir -p "<vault>/.obsidian/plugins/obsidian-outliner"
cp dist/main.js "<vault>/.obsidian/plugins/obsidian-outliner/main.js"
cp manifest.json styles.css "<vault>/.obsidian/plugins/obsidian-outliner/"
```

3. Reload Obsidian (or reopen the vault) and enable **Outliner** under **Settings > Community plugins**.

### From within Obsidian (upstream community release)

- Open **Settings > Community plugins**
- Turn off **Restricted mode**
- Click **Browse** and search for **Outliner**
- Click **Install**, then **Enable**

### Manual installation from release assets

Download `main.js`, `manifest.json`, and `styles.css` from a release and place them into `<vault>/.obsidian/plugins/obsidian-outliner`.

## How to use

Create a nested list and reorganize items using the keyboard overrides, Command Palette actions (`Ctrl+P` / `Cmd+P`, search `Outliner`), or bullet drag handles described below. Commands without a default shortcut can be bound to any key combination under **Settings > Hotkeys**.

## Features

### Swap between bullets and Markdown headings

Promote outline bullets into standard column-0 CommonMark ATX headings (`#` through `######`) so they index in Obsidian's built-in **Outline** pane and `[[#Heading]]` link autocomplete, or convert headings (along with their body lists) back into nested bullets.

| Command                                                  | Command ID                                      | Behavior                                                                                                                                                                                                               |
| -------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Swap bullet and Markdown heading                         | `obsidian-outliner:toggle-bullet-heading`       | Converts the bullet at the cursor into an ATX heading (inferring `#` depth from preceding headings plus list nesting and outdenting its children), or converts a heading and its owned list back into a nested bullet. |
| Promote heading level (or convert bullet to heading)     | `obsidian-outliner:promote-heading-level`       | Decreases `#` count by one level (for example `###` to `##`), or converts a bullet into a heading.                                                                                                                     |
| Demote heading level (or convert H6 to bullet)           | `obsidian-outliner:demote-heading-level`        | Increases `#` count by one level (for example `##` to `###`), or converts an `######` heading back into a bullet.                                                                                                      |
| Promote top list levels to Markdown headings             | `obsidian-outliner:promote-outline-to-headings` | Batch-converts the top outline tier(s) of the current list into headings while keeping leaf items as column-0 bullets.                                                                                                 |
| Convert heading section and subheadings into nested list | `obsidian-outliner:collapse-section-to-bullets` | Collapses the current heading section (and all nested subheadings) into a single nested bullet tree while preserving fenced code blocks verbatim.                                                                      |

Example single-item swap on `- Architecture`:

```markdown
# Project Plan

- Architecture
  - Storage engine
    - SQLite WAL mode
```

becomes:

<!-- prettier-ignore -->
```markdown
# Project Plan

## Architecture
- Storage engine
  - SQLite WAL mode
```

When **Visually indent headings by level** is enabled, `H2`–`H6` lines are indented visually in the editor (`1.25rem` per heading depth) while keeping `#` markers at column 0 in the Markdown file so CommonMark parsers and Obsidian's Outline pane continue to index every heading.

| Setting                           | Default value |
| --------------------------------- | :-----------: |
| Visually indent headings by level |    `true`     |

### Pin parent list items while scrolling

When scrolling through a deep outline, **Pin parent list items while scrolling** keeps up to 4 off-screen ancestor bullets pinned in a compact bar at the top of the editor so you always see where the visible lines sit in the hierarchy.

- Click any pinned row to move the cursor to that ancestor item and scroll it into view.
- Accounts for Obsidian's inline note title and properties block above the document body.
- Respects active zoom ranges when used alongside [Obsidian Zoom](https://github.com/vslinko/obsidian-zoom).

| Setting                               | Default value |
| ------------------------------------- | :-----------: |
| Pin parent list items while scrolling |    `true`     |

### Move lists back and forth

Move list items together with their child subtrees and continuation notes without breaking list structure or ordered-list numbering.

| Command                       |       Default hotkey (Windows/Linux)        |             Default hotkey (MacOS)             |                                    Mobile Quick Action                                    |
| ----------------------------- | :-----------------------------------------: | :--------------------------------------------: | :---------------------------------------------------------------------------------------: |
| Move list and sublists up     | <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>↑</kbd> | <kbd>Command</kbd><kbd>Shift</kbd><kbd>↑</kbd> |  ![](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/icons/move-up.png)  |
| Move list and sublists down   | <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>↓</kbd> | <kbd>Command</kbd><kbd>Shift</kbd><kbd>↓</kbd> | ![](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/icons/move-down.png) |
| Indent the list and sublists  |               <kbd>Tab</kbd>                |                 <kbd>Tab</kbd>                 |  ![](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/icons/indent.png)   |
| Outdent the list and sublists |       <kbd>Shift</kbd><kbd>Tab</kbd>        |         <kbd>Shift</kbd><kbd>Tab</kbd>         |  ![](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/icons/outdent.png)  |

| Setting             | Default value |
| ------------------- | :-----------: |
| Enhance the Tab key |    `true`     |

### Multi-item subtree operations

Select across multiple list items (including reversed selections and full-line selections ending at column 0 of the next line) to act on every selected item and its nested children as a unit:

- **Indent / Outdent** (`Tab` / `Shift+Tab` or Command Palette)
- **Move list and sublists up / down**
- **Fold / Unfold** and recursive depth-folding commands
- **Cycle list item type (bullet, numbered, task)**
- **Drag-and-Drop:** dragging any bullet handle inside a multi-item sibling selection moves all selected sibling subtrees together and renumbers affected ordered lists.

Enable **Auto-expand selection to full list items** if you want cross-item pointer or keyboard selections to snap automatically to full item and child boundaries.

| Setting                                  | Default value |
| ---------------------------------------- | :-----------: |
| Auto-expand selection to full list items |    `false`    |

### Indent-aware paste for lists

Pasting copied list items (including headless subtrees copied via progressive `Ctrl+A` / `Cmd+A`) into an outline automatically rebases their indentation to match the target bullet depth, preserves relative nesting among pasted children, and renumbers ordered items:

- Pasting onto an empty bullet or empty task checkbox (`- ` or `- [ ] `) replaces the empty item cleanly instead of producing `- - ` double markers.
- Pasting at the start of an existing item's text inserts the pasted subtree directly above that item at the same level; pasting elsewhere in an item nests or appends consistently.
- Normal prose pastes, fenced code blocks, and selections spanning outside a list fall back to Obsidian's default paste behavior.

| Setting                      | Default value |
| ---------------------------- | :-----------: |
| Indent-aware paste for lists |    `true`     |

### Fold, unfold, and focus branches

Requires **Fold indent** to be enabled in Obsidian's **Settings > Editor**.

| Command                                    | Command ID                                     | Default hotkey (Windows/Linux) |     Default hotkey (MacOS)     |                                  Mobile Quick Action                                   |
| ------------------------------------------ | ---------------------------------------------- | :----------------------------: | :----------------------------: | :------------------------------------------------------------------------------------: |
| Fold the list                              | `obsidian-outliner:fold`                       |  <kbd>Ctrl</kbd><kbd>↑</kbd>   | <kbd>Command</kbd><kbd>↑</kbd> |  ![](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/icons/fold.png)  |
| Unfold the list                            | `obsidian-outliner:unfold`                     |  <kbd>Ctrl</kbd><kbd>↓</kbd>   | <kbd>Command</kbd><kbd>↓</kbd> | ![](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/icons/unfold.png) |
| Focus current branch (fold other branches) | `obsidian-outliner:focus-current-branch`       |               —                |               —                |                                           —                                            |
| Fold list and all sublists recursively     | `obsidian-outliner:fold-subtree-recursively`   |               —                |               —                |                                           —                                            |
| Unfold one more level of sublists          | `obsidian-outliner:unfold-subtree-next-level`  |               —                |               —                |                                           —                                            |
| Unfold list and all sublists recursively   | `obsidian-outliner:unfold-subtree-recursively` |               —                |               —                |                                           —                                            |

- **Focus current branch** unfolds every ancestor of the cursor item (and the item itself) while folding off-path sibling branches across the outline for accordion-style navigation.
- **Fold list and all sublists recursively** folds nested sublists bottom-up so unfolding the parent later reveals children still folded.
- **Unfold one more level of sublists** expands one hierarchy tier at a time on each invocation.

### Task sorting and list-type cycling

| Command                                       | Command ID                               | Behavior                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Move completed tasks to bottom of list        | `obsidian-outliner:sink-completed-items` | Moves `[x]`, `[X]`, and `[-]` task items (with their continuation notes and child subtrees) to the bottom of the list in stable order and renumbers ordered task lists. If a single targeted item's direct children have completed tasks above open ones, sorts those children first; otherwise sorts the active sibling list. |
| Cycle list item type (bullet, numbered, task) | `obsidian-outliner:cycle-list-type`      | Cycles the current item or multi-item selection through `-` → `1.` → `- [ ]` → `-`, preserving cursor text offset and renumbering ordered siblings.                                                                                                                                                                            |

### Improve the style of your lists

If you like the list bullet styles from the demo above, keep them enabled in the plugin settings tab.

> **Disclaimer:** List styles are designed for Obsidian's built-in default theme.

| Setting                         | Default value |
| ------------------------------- | :-----------: |
| Improve the style of your lists |    `true`     |

### Draw vertical indentation lines

> **Disclaimer:** Vertical indentation lines are designed for Obsidian's built-in default theme.

![Demo of vertical indentation lines](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/demos/demo2.gif)

| Setting                                |                     Default value                      |
| -------------------------------------- | :----------------------------------------------------: |
| Draw vertical indentation lines        |                        `false`                         |
| Vertical indentation line click action | `Toggle Folding` (`None`, `Zoom In`, `Toggle Folding`) |

### Stick the cursor to the content

Keep the cursor out of list formatting markers and task checkboxes during cursor movement, backspace/delete, and selection.

| Setting                         |                                                            Default value                                                            |
| ------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------: |
| Stick the cursor to the content | `Stick cursor out of bullets and checkboxes` (`Never`, `Stick cursor out of bullets`, `Stick cursor out of bullets and checkboxes`) |

### Enhance the Enter key

Make `Enter` and Vim `o`/`O` follow outliner conventions:

- `Enter` outdents an empty list item (or exits the list at the top level) when **Outdent empty items with Enter** is enabled. Disable **Outdent empty items with Enter** to keep empty bullets/checkboxes and continue the list instead.
- `Enter` on a parent item with children creates a new item at the children's level.
- `Shift+Enter` inserts an indented continuation note line under the current bullet.
- In Vim mode, `o` and `O` insert new bullets at the appropriate outline level when **Vim-mode o/O inserts bullets** is enabled.

[More info](https://github.com/vslinko/obsidian-outliner/discussions/98#discussioncomment-649514)

| Setting                        | Default value |
| ------------------------------ | :-----------: |
| Enhance the Enter key          |    `true`     |
| Outdent empty items with Enter |    `true`     |
| Vim-mode o/O inserts bullets   |    `true`     |

### Enhance the <kbd>Ctrl</kbd><kbd>A</kbd> or <kbd>Cmd</kbd><kbd>A</kbd> behavior

Press the shortcut once to select the current list item's text. Press it again to expand the selection to the entire list.

| Setting                              | Default value |
| ------------------------------------ | :-----------: |
| Enhance the Ctrl+A or Cmd+A behavior |    `true`     |

### Drag-and-Drop

![Demo of Drag-and-Drop](https://raw.githubusercontent.com/vslinko/obsidian-outliner/main/demos/demo4.gif)

| Setting       | Default value |
| ------------- | :-----------: |
| Drag-and-Drop |    `true`     |

Plugins that render their own widget in place of the list bullet can make it a drag handle by adding the `data-outliner-drag-handle` attribute to the widget's element.

### Debug mode

Open DevTools (`Command+Option+I` on macOS or `Control+Shift+I` on Windows/Linux) to inspect or copy debug logs, or run **Outliner: Show System Info** from the Command Palette.

| Setting    | Default value |
| ---------- | :-----------: |
| Debug mode |    `false`    |

## Pricing

This plugin is free for everyone.

### Patrons & Supporters

Upstream author Viacheslav Slinko thanks the supporters of Obsidian Outliner:

- [Lucas D](https://twitter.com/lucasdreier)
- Philipp K.
- [Daniel B.](https://github.com/danieltomasz)
- Mat Rhein ([@mat_rhein7](http://twitter.com/mat_rhein7))
- [Ollie Lovell](https://www.ollielovell.com/)
- Faiz MK ([@faizkhuzaimah](http://twitter.com/faizkhuzaimah))
- more patrons and anonymous supporters
