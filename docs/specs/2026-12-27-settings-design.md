# Connect settings, rewritten

## Why

Settings grew tab by tab. Space is wasted (the package list is capped at 768 px in a card that fills the screen, other tabs stick to the border), buttons hide behind three-dot menus, drives are managed in two places, and nothing covers the signed-in person. "Delete" on a drive in Danger Zone acts at once, without asking.

It is for people who use Connect, and also for developers. Everyday things come first in plain words; technical detail is one click away, never in the way.

## Goals

- Every tab uses the width it has and shares one spacing, heading and row style.
- Install, Update and Remove are visible where they apply.
- Anything that loses data asks first and says what is lost.
- Nothing is hidden behind a mode.

## Not goals

- New server features, organisations, or settings that sync between browsers.
- Changing how packages are installed or how drives sync.
- Per-drive settings (rename, sharing); the drive settings dialog keeps those.
- Core Connect without the generic plugin: its own Appearance and Packages tabs keep their content.

## Approaches

- **A. One page, developer group last (picked).** Nothing hidden, no mode to explain. Users see three entries they rarely need.
- **B. A developer-mode switch.** Cleanest for users, but "I cannot see that" becomes a support answer, and it is per browser. Can be added to A later.
- **C. Two pages.** Clear split, but packages belong on both and would be built twice.

## Structure

    You          Account        /settings/account
                 Appearance     /settings/appearance
    Workspace    Drives         /settings/drives
                 Packages       /settings/package-manager
                 AI Assistant   /settings/ai-assistant    (only where enabled)
    Developer    Diagnostics    /settings/diagnostics
                 Storage        /settings/storage
                 About          /settings/about

- Existing addresses stay, because projects replace tabs by path and links exist. `/settings/danger-zone` redirects to `/settings/drives`. `/settings/default-editors` is gone (it had no effect).
- A tab names its group with an optional `group` in `ConnectSettingsTab` (`you`, `workspace`, `developer`). A tab without one, such as a project's own, is listed under Workspace. `order` sorts within the group. A group without tabs has no heading.
- `/settings` opens the first tab that applies: Account when a sign-in is possible, as today otherwise. The package links elsewhere in Connect keep opening Packages.
- `genericSettingsTabs["danger-zone"]` stays exported for one minor version, deprecated, so a project that spreads it still builds; its tab then shows as the project defines it.

## Layout

- Wide screens: groups and tabs on the left (about 200 px), content on the right, in one scroll area whose scrollbar is at the window's edge. No frame around the content; 24 px inset. Lists use the full width. Forms and text stay at a readable width (about 640 px).
- Phones (below `md`): `/settings` is the list of groups and tabs; a tab opens full screen with a back button. This replaces the scrolling tab row, and the redirect to the first tab does not happen there.
- The theme switch moves from the bottom of the tab list into Appearance.
- Shared parts, in the design system: page heading with one line of explanation, section, row (title, line of text, state, actions, optional details), empty state, and danger button. All tabs use them.
- Keyboard and screen readers: rows open with a real button (`aria-expanded`); each action names its subject ("Remove Atlas"); headings follow the group and tab order.

## Tabs

**Account.** Signed in: picture and name from Renown, short address with copy, "View on Renown", Sign out. Signed out: one line on what signing in gives you, and Sign in. Below: **Privacy**, a switch for analytics cookies, the same choice as the banner; today it cannot be changed after the banner. Hidden when the deployment has no analytics.

**Appearance.** Theme (light, dark, system), then the home page options as today.

**Drives.** One row per drive: icon, name, "In sync" / "Syncing" / "Offline" / "Needs attention" / "Only on this device", Remove. Details: server address, server version, drive id with copy. Remove opens the existing delete dialog, with text by kind:

- Synced drive: removed from this browser; the server and other people keep it; you can add it again. Changes not sent yet are lost, and the dialog says how many when that is known.
- Only on this device: deleted for good.
- Where Connect works directly on a server's reactor instead of its own copy, removing would delete the drive on the server: the dialog says so.

Remove is not offered without the permission to delete drives.

**Packages.** One row per package.

    [Installed 12] [Available]   [Search]                    [Update all (3)]
    INSTALLED FROM REGISTRY (9)
    > power-bd         Business development for...  [1.0.37 v]  [Update to 1.0.38]  ...
    > knowledge-note   Team-wide memory system...   [1.0.68 v]                      ...
    BUILT IN (3)
    > workflow         Workflows in Connect...      6.3.14      1 mismatch

- Available rows have an Install button for the picked version. Installed rows have Update when there is one; picking another version makes it "Switch to X". Only Uninstall is in the menu, and it asks first.
- Update all appears from two updates on, runs one after another, and a failure does not stop the rest.
- Details: full description, category, publisher, link, and each dependency mismatch with what is required and provided. The mismatch label opens them.
- Registry packages come first: only those can be changed here.

**AI Assistant.** Same fields, new layout.

**Diagnostics.** Inspector (opens as today), and a table of the connected servers with their version and git hash.

**Storage.** How much this browser uses, when it can tell, and Clear local data with the existing dialog. Its text names what is lost: drives that are only on this device and changes not sent yet.

**About.** Connect version, git hash and CLI version, each with copy, and "Copy all" for a bug report. The dependency list is folded.

## Steps

Each step ships on its own and leaves settings working.

1. Shell: groups, layout, phone list, shared parts; existing tabs moved into it.
2. Packages.
3. Drives, Storage, Diagnostics; Danger Zone goes.
4. Account, Appearance, About.

## Testing

- Router tests for groups, order, hidden tabs, the redirect, project tabs without a group, and the phone list.
- Component tests per tab, including every confirmation text and a failing Update all.
- In a browser at 390, 1280 and 2560 px, light and dark.

## Left to the builder

File layout, exact spacing, icons and wording not quoted here.
