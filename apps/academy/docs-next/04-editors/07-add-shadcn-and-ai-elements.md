---
title: Add shadcn and AI Elements
description: Set up shadcn components and Vercel AI Elements in an editor, with the `components.json`, imports and `style.css` changes a Powerhouse project needs. Read it when an editor needs a primitive, such as a chat UI, that the design system lacks.
---

# Add shadcn and AI Elements

Use shadcn or Vercel AI Elements only for primitives that `@powerhousedao/design-system` and `@powerhousedao/document-engineering` lack, such as a chat UI built from `Conversation`, `Message` and `PromptInput`. The steps put the components inside one editor's folder. Replace `<name>` with that folder's name.

## Set up shadcn

1. Install the dependencies:

   ```bash
   pnpm add class-variance-authority clsx tailwind-merge lucide-react tw-animate-css
   ```

2. Write `components.json` at the project root by hand, instead of running `shadcn init`. The shadcn and AI Elements CLIs read its `@/` aliases when they install components. Don't add those aliases to `tsconfig.json`.

   ```json
   {
     "$schema": "https://ui.shadcn.com/schema.json",
     "style": "new-york",
     "rsc": false,
     "tsx": true,
     "tailwind": {
       "config": "",
       "css": "style.css",
       "baseColor": "neutral",
       "cssVariables": true
     },
     "aliases": {
       "components": "@/editors/<name>/components",
       "utils": "@/editors/<name>/lib/utils",
       "ui": "@/editors/<name>/components/ui",
       "lib": "@/editors/<name>/lib",
       "hooks": "@/editors/<name>/hooks"
     },
     "iconLibrary": "lucide"
   }
   ```

3. Create the `cn` helper:

   ```ts
   // editors/<name>/lib/utils.ts
   import type { ClassValue } from "clsx";
   import { clsx } from "clsx";
   import { twMerge } from "tailwind-merge";

   export function cn(...inputs: ClassValue[]) {
     return twMerge(clsx(inputs));
   }
   ```

4. Add `@import "tw-animate-css";` to `style.css`.

## Keep the design system's theme

The design system's `theme.css`, which Connect loads, already defines the tokens shadcn components use. It has the `:root` and `.dark` values, their `@theme inline` mapping, and the `dark` variant.

- Delete any `:root`, `.dark`, `@theme inline` or `@custom-variant` block that a CLI writes into `style.css`.
- To change colors in this project's Connect, override tokens in `hosts/connect/style.css`. See [Theme and brand Connect](../08-connect/08-styles-and-branding.md). Tokens in `style.css` would change every Connect that loads the package.

## Add AI Elements

1. Check each component name in the [AI Elements documentation](https://ai-sdk.dev/elements).
2. Install the components with Vercel's CLI, not shadcn's:

   ```bash
   npx ai-elements@latest add conversation message reasoning tool prompt-input code-block
   ```

3. If the CLI writes `components/ai-elements/` at the project root, move that folder to `editors/<name>/components/ai-elements/`. Then delete the empty root `components/` folder.

## Fix the imports of generated files

The project has no `@/` alias, and its relative imports need a `.js` extension. In every file the CLIs wrote, rewrite the imports as relative paths that end in `.js`:

| In | Before | After |
| --- | --- | --- |
| `components/ai-elements/` | `@/editors/<name>/components/ui/button` | `../ui/button.js` |
| `components/ai-elements/` | `@/editors/<name>/lib/utils` | `../../lib/utils.js` |
| `components/ui/` | `@/editors/<name>/lib/utils` | `../../lib/utils.js` |
| any folder | `./shimmer` | `./shimmer.js` |

## Connect the document model to the components

AI Elements take the Vercel AI SDK's message types. Don't convert the document's state to those types. Write thin wrapper components in `editors/<name>/components/` that pass the document's data to the components as plain props.

Build the wrappers from these components:

- `Conversation` and `ConversationContent`
- `Message`, `MessageContent` and `MessageResponse`
- `Reasoning`, `ReasoningTrigger` and `ReasoningContent`
- `Tool`, `ToolHeader`, `ToolContent`, `ToolInput` and `ToolOutput`

For a tool call that the document stores, give `ToolHeader` `type="dynamic-tool"`, the tool's name in `toolName`, and a `state`:

- `"input-available"` when the call has no result yet.
- `"output-available"` when the call has a result.
- `"output-error"` when the call failed.

The editor's folder then looks like this:

```
editors/<name>/
  editor.tsx
  module.ts
  lib/utils.ts
  components/
    ai-elements/
    ui/
    ...
```
