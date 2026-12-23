# Multi-item selection indents siblings together

- applyState:

```md
- First
- |Second
- Third|
```

- execute: `obsidian-outliner:indent-list`
- assertState:

```md
- First
  - |Second
  - Third|
```

# Multi-item selection moves siblings up and down together

- applyState:

```md
- First
- |Second
- Third|
```

- execute: `obsidian-outliner:move-list-item-up`
- assertState:

```md
- |Second
- Third|
- First
```

- execute: `obsidian-outliner:move-list-item-down`
- assertState:

```md
- First
- |Second
- Third|
```

# Sink completed tasks moves checked and cancelled items to bottom

- applyState:

```md
- Project
  - [x] Done task
  - [ ] Active |task
  - [-] Cancelled task
  - [ ] Next task
```

- execute: `obsidian-outliner:sink-completed-items`
- assertState:

```md
- Project
  - [ ] Active |task
  - [ ] Next task
  - [x] Done task
  - [-] Cancelled task
```

# Cycle list type rotates bullet to numbered to task and back

- applyState:

```md
- First
- B|eta
```

- execute: `obsidian-outliner:cycle-list-type`
- assertState:

```md
- First
1. B|eta
```

- execute: `obsidian-outliner:cycle-list-type`
- assertState:

```md
- First
- [ ] B|eta
```

- execute: `obsidian-outliner:cycle-list-type`
- assertState:

```md
- First
- B|eta
```

# Toggle bullet and heading promotes and round-trips back with children

- applyState:

```md
# Spec

- Storage| Layer
  - SQLite
    - WAL
```

- execute: `obsidian-outliner:toggle-bullet-heading`
- assertState:

```md
# Spec

## Storage| Layer
- SQLite
  - WAL
```

- execute: `obsidian-outliner:toggle-bullet-heading`
- assertState:

```md
# Spec

- Storage| Layer
  - SQLite
    - WAL
```

# Accordion focus folds sibling branches while keeping active path open

- applyState:

```md
- Section 1
  - Active|
    - Child
  - Sibling
    - Sibling child
- Section 2
  - Other
```

- execute: `obsidian-outliner:focus-current-branch`
- assertState:

```md
- Section 1
  - Active|
    - Child
  - Sibling #folded
    - Sibling child
- Section 2 #folded
  - Other
```
