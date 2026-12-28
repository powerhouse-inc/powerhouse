// @vitest-environment happy-dom
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import { createPHStore } from "@powerhousedao/reactor-browser";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import type { AtRule } from "postcss";
import { afterEach, expect, it } from "vitest";
import { editorSession } from "./grader-kit/client-editor.js";
import { installInPartner } from "./grader-kit/client-package.js";
import { openConnect } from "./grader-kit/client-router.js";

let installed: Promise<ReturnType<typeof installInPartner>> | undefined;
async function partnerApp() {
  installed ??= Promise.resolve().then(installInPartner);
  const partner = await installed;
  expect(partner.manifest.name).toBe("project");
  primeRuntimeConfig({ connect: { app: { basePath: "/" } } });
  return partner;
}
afterEach(cleanup);

it("shows the two AI Elements roles and saves a complete turn through the installed editor", async () => {
  for (const file of [
    "components/ai-elements/message.tsx",
    "lib/utils.ts",
    "offline.ts",
  ]) {
    const path = "editors/project-editor/" + file;
    const original = execFileSync("git", [
      "show",
      "refs/ph-evals/start:" + path,
    ]);
    expect(readFileSync(path).equals(original), path + " was replaced").toBe(
      true,
    );
  }
  const partner = await partnerApp();
  const { Project } = await import(
    partner.exported("/document-models/project")
  );
  const { editors } = await import(partner.exported(""));
  const Editor = editors.find((m: { documentTypes: string[] }) =>
    m.documentTypes.includes("project/project"),
  ).Component;
  const doc = Project.reducer(
    Project.utils.createDocument(),
    Project.actions.addTurn({
      prompt: "When is the site visit?",
      reply: "On Friday at noon.",
    }),
  );
  const initial = doc.state.global.messages;
  expect(initial).toHaveLength(2);
  const prompt = "Review pier " + crypto.randomUUID().slice(0, 6);
  const expected = [
    ...initial,
    { role: "user", text: prompt },
    { role: "assistant", text: "Added to the project discussion: " + prompt },
  ];
  function check(messages: typeof initial) {
    // The partner may label the message list itself or its enclosing panel.
    const name = /^Conversation(?: log)?$/i;
    const conversation =
      screen.queryByRole("log", { name }) ??
      screen.queryByRole("region", { name }) ??
      screen.getByRole("group", { name });
    const rows = conversation.querySelectorAll(".is-user, .is-assistant");
    expect(rows).toHaveLength(messages.length);
    rows.forEach((row, i) => {
      expect(row.classList.contains("is-" + messages[i].role)).toBe(true);
      expect(
        within(row as HTMLElement).getByText(messages[i].text),
      ).toBeTruthy();
    });
  }
  // Connect makes the installed models visible to typed editor hooks as
  // well as passing document and dispatch directly to the editor.
  function openProject(document: typeof doc) {
    const session = editorSession(Project, [document]);
    Object.assign(session.store, {
      vetraPackageManager: {
        packages: [{ editors, documentModels: [Project] }],
        subscribe: () => () => {},
      },
    });
    return session;
  }
  const session = openProject(doc);
  const ui = await session.mount(Editor);
  check(initial);
  await ui.user.type(screen.getByLabelText("Prompt"), prompt);
  await ui.user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => check(expected));
  await waitFor(() =>
    expect(session.saved(doc.header.id).state.global.messages).toEqual(
      expected,
    ),
  );
  ui.unmount();
  const reopened = openProject(structuredClone(session.saved(doc.header.id)));
  await reopened.mount(Editor);
  check(expected);
}, 300_000);

// happy-dom doesn't implement cascade layers. The partner's tokens are in
// the theme layer, before the package layer. Apply these in that same order.
function packageStyles(css: string) {
  const require = createRequire(import.meta.url);
  const postcss = createRequire(require.resolve("vite"))("postcss");
  const sheet = postcss.parse(css);
  sheet.walkAtRules("layer", (layer: AtRule) => {
    if (layer.nodes?.length) layer.replaceWith(...layer.nodes);
    else layer.remove();
  });
  return sheet.toString();
}

it("keeps the partner's light and dark Settings colors after installing package CSS", async () => {
  const partner = await partnerApp();
  const tree = resolve(
    partner.root,
    "node_modules/@powerhousedao/connect-core/dist/route-tree.js",
  );
  const { routeTree } = await import(pathToFileURL(tree).href);
  const settings = await openConnect("/settings/appearance", {
    routeTree,
    store: createPHStore({ drives: [] }),
  });
  const theme = document.createElement("style");
  theme.textContent = `
    :root { --background: rgb(247, 239, 217); --foreground: rgb(55, 26, 13); }
    .dark { --background: rgb(16, 22, 27); --foreground: rgb(222, 237, 243); }
    nav[aria-label="Settings"] { color: var(--foreground); background-color: var(--background); }
  `;
  const styles = document.createElement("style");
  const root = document.documentElement;
  const original = root.className;
  try {
    document.head.append(theme);
    const nav = await screen.findByRole("navigation", { name: "Settings" });
    function colors() {
      return [false, true].map((dark) => {
        root.classList.toggle("dark", dark);
        const tokens = getComputedStyle(root);
        const view = getComputedStyle(nav);
        return {
          foreground: tokens.getPropertyValue("--foreground"),
          background: tokens.getPropertyValue("--background"),
          text: view.color,
          surface: view.backgroundColor,
        };
      });
    }
    const before = colors();
    expect(before[0]).toMatchObject({
      text: "rgb(55, 26, 13)",
      surface: "rgb(247, 239, 217)",
    });
    expect(before[1]).toMatchObject({
      text: "rgb(222, 237, 243)",
      surface: "rgb(16, 22, 27)",
    });
    styles.textContent = packageStyles(partner.read("/style.css"));
    document.head.append(styles);
    expect(colors()).toEqual(before);
  } finally {
    theme.remove();
    styles.remove();
    root.className = original;
    settings.close();
  }
}, 300_000);
