import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncLinkedRouterTypes } from "./linked-router-types.js";

const LINKED = {
  dependencies: { "@powerhousedao/connect": "link:../powerhouse/apps/connect" },
  devDependencies: { "@tanstack/react-router": "1.170.41" },
};
const INSTALLED = {
  dependencies: { "@powerhousedao/connect": "6.3.0" },
  devDependencies: { "@tanstack/react-router": "1.170.41" },
};
const MARKER =
  "// ph use-local: linked Connect routes share the project's router types.";
const TARGET = "./node_modules/@tanstack/react-router/dist/esm/index.ts";
const ENTRY = `"@tanstack/react-router": [\n        "${TARGET}"\n      ]`;

// The paths section `ph init` writes, shortened.
const TSCONFIG = `{
  "compilerOptions": {
    "rootDir": ".",
    // paths for easy access to project modules
    "paths": {
      "editors": ["./editors/index.ts"],
      // generated tree
      "@powerhousedao/connect/route-tree": ["./.ph/connect-routes.gen.ts"]
    },
    "module": "nodenext"
  },
  "include": ["**/*"]
}
`;
const LAST_PATH = `"@powerhousedao/connect/route-tree": ["./.ph/connect-routes.gen.ts"]`;

let project: string;
const tsconfig = () =>
  readFileSync(path.join(project, "tsconfig.json"), "utf8");
const write = (text: string) =>
  writeFileSync(path.join(project, "tsconfig.json"), text);

const routerDir = () =>
  path.join(project, "node_modules/@tanstack/react-router");
const touch = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "");
};
const ROUTER_MANIFEST = {
  types: "dist/esm/index.d.ts",
  exports: {
    ".": {
      import: { types: "./dist/esm/index.d.ts" },
      require: { types: "./dist/cjs/index.d.cts" },
    },
  },
};
// The installed router: its ESM entry comes from exports, not the folder.
// It ships TypeScript sources too.
const installRouter = () => {
  for (const file of [
    "src/history.ts",
    "dist/esm/index.d.ts",
    "dist/esm/index.js",
    "dist/cjs/index.d.cts",
    "dist/cjs/index.cjs",
  ]) {
    touch(path.join(routerDir(), file));
  }
  writeFileSync(
    path.join(routerDir(), "package.json"),
    JSON.stringify(ROUTER_MANIFEST),
  );
};

beforeEach(() => {
  project = mkdtempSync(path.join(os.tmpdir(), "linked-router-types-"));
  installRouter();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(project, { recursive: true, force: true });
});

describe("syncLinkedRouterTypes", () => {
  it("maps the router to the project's copy after the last path, in the file's style", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(
      TSCONFIG.replace(
        `${LAST_PATH}\n`,
        `${LAST_PATH},\n      ${MARKER}\n      ${ENTRY}\n`,
      ),
    );
  });

  it("changes nothing when run again", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    const linked = tsconfig();
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(linked);
  });

  it("restores the original bytes once nothing is linked", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("counts only a link: spec of a Powerhouse package as linked", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, {
      dependencies: { "left-pad": "link:../left-pad" },
      peerDependencies: { "@powerhousedao/connect": "*" },
    });
    expect(tsconfig()).toBe(TSCONFIG);
    syncLinkedRouterTypes(project, {
      peerDependencies: { "@powerhousedao/connect": "*" },
      devDependencies: {
        "document-model": "link:/checkout/packages/document-model",
      },
    });
    expect(tsconfig()).toContain(TARGET);
  });

  it("leaves a project that was never linked alone", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it.each([
    ["./vendor/router"],
    ["./node_modules/@tanstack/react-router/dist/esm/index.d.ts"],
    ["./node_modules/@tanstack/react-router/dist/esm/index.js"],
    ["./node_modules/@tanstack/react-router/src/history.ts"],
    ["./vendor/index.ts"],
    [TARGET, "./vendor/router"],
  ])("never changes a mapping the project wrote itself: %j", (...targets) => {
    const own = TSCONFIG.replace(
      `"editors": ["./editors/index.ts"],`,
      `"editors": ["./editors/index.ts"],\n      "@tanstack/react-router": ${JSON.stringify(targets)},`,
    );
    write(own);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(own);
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(own);
  });

  it("removes its mapping after the array was hand-edited", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    write(tsconfig().replace(`"${TARGET}"`, `"${TARGET}", // why`));
    expect(tsconfig()).toContain("// why");
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("removes its mapping without the marker, with a comment beside it", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    write(
      tsconfig()
        .replace(`${MARKER}\n      `, "")
        .replace(ENTRY, `${ENTRY} /* mine */`),
    );
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("removes the mapping wherever it was moved, with its comment", () => {
    const moved = TSCONFIG.replace(
      `"editors": ["./editors/index.ts"],`,
      `${MARKER}\n      ${ENTRY},\n      "editors": ["./editors/index.ts"],`,
    );
    write(moved);
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("keeps trailing commas, CRLF line ends and a comment after the last path", () => {
    const crlf = TSCONFIG.replace(
      `"./.ph/connect-routes.gen.ts"]\n`,
      `"./.ph/connect-routes.gen.ts"], // the tree\n`,
    ).replaceAll("\n", "\r\n");
    write(crlf);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(
      crlf.replace(
        `// the tree\r\n`,
        `// the tree\r\n      ${MARKER}\r\n      ${ENTRY.replaceAll("\n", "\r\n")},\r\n`,
      ),
    );
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(crlf);
  });

  it("fills an empty paths object and empties it again", () => {
    const empty = `{\n  "compilerOptions": {\n    "paths": {}\n  }\n}\n`;
    write(empty);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(
      `{\n  "compilerOptions": {\n    "paths": {\n      ${MARKER}\n      ${ENTRY}\n    }\n  }\n}\n`,
    );
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(empty);
  });

  it.each([
    ["one line", " /* keep */"],
    ["two lines", " /* keep\n         this */"],
    ["one line, then a line comment", " /* keep */ // too"],
  ])(
    "puts the comma after a block comment on the last path, as oxfmt does: %s",
    (_, comment) => {
      const commented = TSCONFIG.replace(
        `"./.ph/connect-routes.gen.ts"]\n`,
        `"./.ph/connect-routes.gen.ts"]${comment}\n`,
      );
      write(commented);
      syncLinkedRouterTypes(project, LINKED);
      const [block, line = ""] = comment.split(/(?= \/\/)/);
      expect(tsconfig()).toContain(
        `"./.ph/connect-routes.gen.ts"]${block},${line}\n      ${MARKER}\n      ${ENTRY}\n`,
      );
      syncLinkedRouterTypes(project, INSTALLED);
      expect(tsconfig()).toBe(commented);
    },
  );

  it("does not create paths that would hide an extended config's", () => {
    const extended = `{\n  "extends": "./base.json",\n  "compilerOptions": {}\n}\n`;
    write(extended);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(extended);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("has no compilerOptions.paths"),
    );
  });

  it("warns instead of mapping a router that is not installed", () => {
    rmSync(path.join(project, "node_modules"), { recursive: true });
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(TSCONFIG);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("is not installed"),
    );
  });

  it("maps nothing when the router ships its entry as TypeScript", () => {
    touch(path.join(routerDir(), "dist/esm/index.ts"));
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("maps nothing when the manifest names types that are missing", () => {
    rmSync(path.join(routerDir(), "dist/esm/index.d.ts"));
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("removes its mapping when the router is gone too", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    rmSync(path.join(project, "node_modules"), { recursive: true });
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("follows the router's types when they move", () => {
    write(TSCONFIG);
    syncLinkedRouterTypes(project, LINKED);
    touch(path.join(routerDir(), "build/main.d.ts"));
    writeFileSync(
      path.join(routerDir(), "package.json"),
      JSON.stringify({ exports: { ".": { types: "./build/main.d.ts" } } }),
    );
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(
      TSCONFIG.replace(
        `${LAST_PATH}\n`,
        `${LAST_PATH},\n      ${MARKER}\n      "@tanstack/react-router": [\n        "./node_modules/@tanstack/react-router/build/main.ts"\n      ]\n`,
      ),
    );
    syncLinkedRouterTypes(project, INSTALLED);
    expect(tsconfig()).toBe(TSCONFIG);
  });

  it("leaves an unreadable tsconfig.json as it is", () => {
    const broken = TSCONFIG.replace(`"module": "nodenext"`, `"module": `);
    write(broken);
    syncLinkedRouterTypes(project, LINKED);
    expect(tsconfig()).toBe(broken);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("could not be read"),
    );
  });

  it("does nothing without a tsconfig.json", () => {
    expect(() => syncLinkedRouterTypes(project, LINKED)).not.toThrow();
  });
});
