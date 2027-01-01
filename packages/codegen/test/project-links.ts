import { symlinkSync } from "node:fs";

export function linkProjectFile(
  target: string,
  file: string,
  skip: (message: string) => void,
) {
  try {
    symlinkSync(target, file, "file");
  } catch (error) {
    if (
      process.platform === "win32" &&
      error instanceof Error &&
      "code" in error &&
      error.code === "EPERM"
    ) {
      skip("Windows file symlink privilege is unavailable");
      return;
    }
    throw error;
  }
}
