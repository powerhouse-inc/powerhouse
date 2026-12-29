import { describe, expect, it } from "vitest";
import { actions, created, lastError, run } from "./helpers.js";

const {
  setSetting,
  removeSetting,
  declareSecret,
  removeSecret,
  declareFile,
  removeFile,
  setSettingsRevision,
} = actions;

describe("Environment: settings, secrets and files", () => {
  it("sets a setting, changes it and removes it", () => {
    expect(
      run(created, setSetting({ name: "LOG_LEVEL", value: "debug" })).state
        .global.settings,
    ).toStrictEqual([{ name: "LOG_LEVEL", value: "debug" }]);
    expect(
      run(
        created,
        setSetting({ name: "LOG_LEVEL", value: "debug" }),
        setSetting({ name: "LOG_LEVEL", value: "info" }),
      ).state.global.settings,
    ).toStrictEqual([{ name: "LOG_LEVEL", value: "info" }]);
    expect(
      run(
        created,
        setSetting({ name: "LOG_LEVEL", value: "debug" }),
        removeSetting({ name: "LOG_LEVEL" }),
      ).state.global.settings,
    ).toStrictEqual([]);
    expect(
      lastError(run(created, removeSetting({ name: "LOG_LEVEL" }))),
    ).toMatch(/no setting/);
  });

  it("refuses a reserved setting name, and the same name as a secret", () => {
    for (const n of [
      "PH_HOST",
      "ACCESS",
      "AUTH_ENABLED",
      "PORT",
      "VETRA_X",
      "NODE_X",
      "PGX",
      "FILE_X",
    ]) {
      expect(
        lastError(run(created, setSetting({ name: n, value: "x" }))),
      ).toMatch(/reserved/);
      expect(lastError(run(created, declareSecret({ name: n })))).toMatch(
        /reserved/,
      );
    }
    expect(
      lastError(run(created, setSetting({ name: "A-B", value: "x" }))),
    ).toMatch(/letters, digits and underscores/);
  });

  it("refuses a value that is too long or holds a NUL, and a 101st setting", () => {
    expect(
      lastError(
        run(created, setSetting({ name: "X", value: "v".repeat(4097) })),
      ),
    ).toMatch(/at most 4096/);
    expect(
      lastError(run(created, setSetting({ name: "X", value: "a\u0000b" }))),
    ).toMatch(/NUL/);
    const d = run(
      created,
      ...Array.from({ length: 101 }, (_, i) =>
        setSetting({ name: `S${i}`, value: "v" }),
      ),
    );
    expect(d.state.global.settings).toHaveLength(100);
    expect(lastError(d)).toMatch(/at most 100/);
  });

  it("a name is a setting or a secret, never both", () => {
    expect(
      lastError(
        run(
          created,
          declareSecret({ name: "API_KEY" }),
          setSetting({ name: "API_KEY", value: "x" }),
        ),
      ),
    ).toMatch(/is a secret/);
    expect(
      lastError(
        run(
          created,
          setSetting({ name: "API_KEY", value: "x" }),
          declareSecret({ name: "API_KEY" }),
        ),
      ),
    ).toMatch(/is a setting/);
  });

  it("declares a secret by name only, once, and removes it", () => {
    const d = run(
      created,
      declareSecret({ name: "API_KEY" }),
      declareSecret({ name: "API_KEY" }),
    );
    expect(d.state.global.secrets).toStrictEqual(["API_KEY"]);
    expect(lastError(d)).toBe("");
    expect(
      run(
        created,
        declareSecret({ name: "API_KEY" }),
        removeSecret({ name: "API_KEY" }),
      ).state.global.secrets,
    ).toStrictEqual([]);
    expect(lastError(run(created, removeSecret({ name: "API_KEY" })))).toMatch(
      /no secret/,
    );
    const many = run(
      created,
      ...Array.from({ length: 101 }, (_, i) =>
        declareSecret({ name: `S${i}` }),
      ),
    );
    expect(many.state.global.secrets).toHaveLength(100);
    expect(lastError(many)).toMatch(/at most 100/);
  });

  it("declares a file, moves it and removes it", () => {
    const d = run(
      created,
      declareFile({ key: "key.pem", mountPath: "/etc/app/key.pem" }),
      declareFile({ key: "key.pem", mountPath: "/etc/app/other.pem" }),
    );
    expect(d.state.global.files).toStrictEqual([
      { key: "key.pem", mountPath: "/etc/app/other.pem" },
    ]);
    expect(
      run(
        created,
        declareFile({ key: "key.pem", mountPath: "/etc/app/key.pem" }),
        removeFile({ key: "key.pem" }),
      ).state.global.files,
    ).toStrictEqual([]);
    expect(lastError(run(created, removeFile({ key: "key.pem" })))).toMatch(
      /no file/,
    );
  });

  it("refuses a file whose key or path could reach elsewhere, a path used twice, and a 21st file", () => {
    expect(
      lastError(
        run(created, declareFile({ key: "../x", mountPath: "/etc/x" })),
      ),
    ).toMatch(/key/);
    expect(
      lastError(
        run(created, declareFile({ key: "x", mountPath: "/etc/../x" })),
      ),
    ).toMatch(/path/);
    expect(
      lastError(run(created, declareFile({ key: "x", mountPath: "/data/x" }))),
    ).toMatch(/path/);
    expect(
      lastError(
        run(
          created,
          declareFile({ key: "a", mountPath: "/etc/x" }),
          declareFile({ key: "b", mountPath: "/etc/x" }),
        ),
      ),
    ).toMatch(/already mounted/);
    const d = run(
      created,
      ...Array.from({ length: 21 }, (_, i) =>
        declareFile({ key: `f${i}`, mountPath: `/etc/f${i}` }),
      ),
    );
    expect(d.state.global.files).toHaveLength(20);
    expect(lastError(d)).toMatch(/at most 20/);
  });

  it("records the settings revision", () => {
    expect(
      run(created, setSettingsRevision({ revision: "0123456789abcdef" })).state
        .global.settingsRevision,
    ).toBe("0123456789abcdef");
    expect(
      lastError(run(created, setSettingsRevision({ revision: "not hex!" }))),
    ).toMatch(/revision/);
  });
});
