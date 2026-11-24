import { lstat, mkdir, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDataless } from "./dataless.js";
import { GLOBAL_IGNORED_FOLDERS, listAudioFiles, listFlpFiles, type DiscoveredProject } from "./project-scanner.js";
import { createZip, type ZipEntry } from "./zip.js";

export const PACKAGE_OPTIONS = [
  { value: "latest", title: "Latest Version + Renders" },
  { value: "full", title: "Full Project Folder" },
] as const;
export type PackageMode = (typeof PACKAGE_OPTIONS)[number]["value"];
const IGNORED_FOLDERS = new Set(["backup", ...GLOBAL_IGNORED_FOLDERS]);

export function isIgnoredPackageFile(name: string): boolean {
  return name === ".DS_Store" || name.startsWith("._") || name === "Icon\r";
}

async function listPackageEntries(project: DiscoveredProject, mode: PackageMode): Promise<ZipEntry[]> {
  if (project.kind === "file") return [{ sourcePath: project.latestFile.path, name: project.latestFile.name }];
  if (mode === "latest") {
    const [versions, audio] = await Promise.all([listFlpFiles(project.path), listAudioFiles(project.path)]);
    const [latest] = versions.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name, "en"));
    if (!latest) throw new Error("There are no FLP files in this project folder.");
    return [latest, ...audio].map(({ path, name }) => ({ sourcePath: path, name }));
  }

  const entries: ZipEntry[] = [];
  async function walk(directory: string, prefix: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const sourcePath = join(directory, entry.name);
      const name = prefix + entry.name;
      if (entry.isFile() && !isIgnoredPackageFile(entry.name)) entries.push({ sourcePath, name });
      else if (entry.isDirectory() && !IGNORED_FOLDERS.has(entry.name.toLowerCase()))
        await walk(sourcePath, `${name}/`);
    }
  }
  await walk(project.path, "");
  if (entries.length === 0) throw new Error("There are no files in this project folder.");
  return entries;
}

export async function collectPackageEntries(
  project: DiscoveredProject,
  mode: PackageMode,
  { platform = process.platform }: { platform?: NodeJS.Platform } = {},
): Promise<ZipEntry[]> {
  const entries = await listPackageEntries(project, mode);
  for (const { sourcePath } of entries) {
    const info = await lstat(sourcePath);
    if (isDataless(info, platform)) throw new Error("Download the project in Finder first.");
  }
  return entries;
}

function hasCode(error: unknown, code: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

export async function uniqueDestination(dir: string, baseName: string) {
  for (let copy = 1; ; copy++) {
    const path = join(dir, copy === 1 ? `${baseName}.zip` : `${baseName} (${copy}).zip`);
    try {
      await lstat(path);
    } catch (error) {
      if (hasCode(error, "ENOENT")) return path;
      throw error;
    }
  }
}

export async function packageProject(
  project: DiscoveredProject,
  mode: PackageMode,
  downloadsDir = join(homedir(), "Downloads"),
) {
  const entries = await collectPackageEntries(project, mode);
  await mkdir(downloadsDir, { recursive: true });
  // Another command can take the same filename while the archive is being built.
  for (;;) {
    const path = await uniqueDestination(downloadsDir, project.name);
    try {
      return await createZip(path, entries);
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
  }
}
