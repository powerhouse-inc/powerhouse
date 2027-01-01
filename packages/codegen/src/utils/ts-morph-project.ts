import { readTypeScriptConfig } from "@powerhousedao/shared/clis/real-paths";
import path from "path";
import { IndentationText, Project, ts } from "ts-morph";

export const DEFAULT_PROJECT_OPTIONS = {
  // don't add files from the tsconfig.json file, only use the ones we need
  skipAddingFilesFromTsConfig: true,
  // don't load library files, we only need the files we're adding
  skipLoadingLibFiles: true,
  // formatting rules consistent with the project's formatter
  manipulationSettings: {
    useTrailingCommas: true,
    indentationText: IndentationText.TwoSpaces,
    indentMultiLineObjectLiteralBeginningOnBlankLine: true,
  },
} as const;

/** Returns the minimal typescript config for use in ts-morph file generation */
export function getDefaultProjectOptions(tsConfigFilePath: string) {
  return {
    ...DEFAULT_PROJECT_OPTIONS,
    tsConfigFilePath,
  };
}

/** Instantiates a ts-morph Project from `<projectDir>/tsconfig.json` with the default typescript config */
export function buildTsMorphProject(projectDir: string) {
  try {
    return new Project({
      ...DEFAULT_PROJECT_OPTIONS,
      tsConfigFilePath: path.resolve(projectDir, "tsconfig.json"),
      /* This avoids adding many files that are referenced by a given tsconfig in a monorepo
       * Probably only relevant for internal testing in this monorepo */
      skipFileDependencyResolution: true,
    });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    let message = error.message;
    if ("code" in error && error.code === "ENOENT") {
      // Import discovery can find a parent config. Diagnose it, but never
      // anchor projectPath's generated files in the parent directory.
      const root = path.resolve(projectDir);
      const config = ts.findConfigFile(root, (file) => ts.sys.fileExists(file));
      const { issue } = readTypeScriptConfig(ts, root, config);
      if (!issue) throw error;
      message = issue;
    }
    throw new Error("Could not load tsconfig.json. " + message, {
      cause: error,
    });
  }
}
