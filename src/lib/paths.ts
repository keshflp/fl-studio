import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { posix, win32 } from "node:path";

export function normalizePathForCompare(targetPath: string, platform = process.platform): string {
  const path = platform === "win32" ? win32 : posix;
  const normalized = path.normalize(targetPath);
  const root = path.parse(normalized).root;
  const trimmed =
    normalized.length > root.length && normalized.endsWith(path.sep) ? normalized.slice(0, -1) : normalized;
  return platform === "win32" ? trimmed.toLowerCase() : trimmed;
}

export function pathsEqual(a: string, b: string, platform = process.platform): boolean {
  return normalizePathForCompare(a, platform) === normalizePathForCompare(b, platform);
}

export function isSubpath(parent: string, child: string, platform = process.platform): boolean {
  const path = platform === "win32" ? win32 : posix;
  const relative = path.relative(normalizePathForCompare(parent, platform), normalizePathForCompare(child, platform));
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export type PathHealth =
  { status: "available" } | { status: "missing" | "not-directory" | "inaccessible"; message: string };

export async function getPathHealth(targetPath: string): Promise<PathHealth> {
  try {
    const info = await stat(targetPath);
    if (!info.isDirectory()) return { status: "not-directory", message: "This path is not a folder." };

    await access(targetPath, constants.R_OK);
    return { status: "available" };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return { status: "missing", message: "The folder could not be found." };
    }

    return { status: "inaccessible", message: "Could not read this folder. Check access and drive availability." };
  }
}
