# Settings: a compact package list

## Why

The space on the settings page is badly used. The package list is capped at 768 px inside a card that fills the screen, so half of it is empty and the scrollbar sits in the middle. Each package takes five labelled lines, so about four of twelve fit. Install and Update are hidden behind a three-dot menu.

## Goals

- The list uses the whole card; the scrollbar is at its edge.
- One row per package, versions and actions in line. Twelve packages fit on a normal desktop screen.
- Install and Update are visible buttons.

## Not part of this

- What counts as a shared-dependency mismatch, how packages are installed, and registry requests.
- The content of the other settings tabs.

## Approaches

- **A. Compact list, details on demand (picked).** Best for checking and updating; easy to compare.
- **B. Card grid.** Fills the width, but versions and updates are hard to compare.
- **C. List beside details.** Room for detail, but a click for everything and a second layout for phones.

## Design

    Packages  [Installed 12] [Available]   [Search]          [Update all (3)]
    INSTALLED FROM REGISTRY (9)
    > power-bd         Business development for...  [1.0.37 v]  [Update to 1.0.38]  ...
    > knowledge-note   Team-wide memory system...   [1.0.68 v]  ! 1 mismatch        ...
    LOCALLY INSTALLED (3)
    > workflow         Workflows in Connect...      6.3.14      ! 1 mismatch

- **Header:** tabs (as wide as their text), search and "Update all" share one line.
- **Row:** name, one line of description cut off at the end, version, state, action. Full package name, scope included.
- **Actions:** Available rows have an Install button that uses the picked version. Installed rows have an Update button when there is an update; picking another version turns it into "Switch to X". Only Uninstall stays in the menu. A button shows that it is working and cannot be pressed twice.
- **Update all:** shown from two updates on; runs one after another, a failure does not stop the rest.
- **Details:** opening a row shows the full description, category, publisher, link and the text of each shared-dependency warning. The warning opens the row, so its reason no longer needs a hover.
- **Order:** packages from the registry first, because only those can be changed here; locally installed ones after.
- **Phone:** name and action on the first line, version and state on the second; tabs and search stack.
- **Keyboard and screen readers:** rows open with a real button (`aria-expanded`); each action names its package.

## Testing

Component tests for install, update, switch version, update all with one failure, opening details and warnings, and local rows without actions. Existing settings tests keep passing. Checked in a browser at 390, 1280 and 2560 px, light and dark.
