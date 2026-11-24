import { readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { getPathHealth, type PathHealth } from "./paths.js";

export const AUDIO_FILE_EXTENSIONS = new Set([
  ".wav",
  ".mp3",
  ".flac",
  ".ogg",
  ".oga",
  ".opus",
  ".aif",
  ".aiff",
  ".aifc",
  ".m4a",
  ".aac",
  ".wma",
]);

export const PRIMARY_IGNORED_FOLDERS = ["Backup", "Templates", "Project bones"] as const;

async function listFiles(directory: string, matches: (name: string) => boolean) {
  const entries = await readdir(directory, { withFileTypes: true });
  const matchingEntries = entries.filter((entry) => entry.isFile() && matches(entry.name));

  return Promise.all(
    matchingEntries.map(async (entry) => {
      const path = join(directory, entry.name);
      const { mtimeMs } = await stat(path);
      return { name: entry.name, path, modifiedAt: mtimeMs };
    }),
  );
}

export function listFlpFiles(directory: string) {
  return listFiles(directory, (name) => name.toLowerCase().endsWith(".flp"));
}

export function listAudioFiles(directory: string) {
  return listFiles(directory, (name) => AUDIO_FILE_EXTENSIONS.has(extname(name).toLowerCase()));
}

export async function listProjectFolders(directory: string, ignoreFolders: readonly string[] = []) {
  const entries = await readdir(directory, { withFileTypes: true });
  const ignoredNames = new Set(ignoreFolders.map((name) => name.toLowerCase()));
  const folders = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || ignoredNames.has(entry.name.toLowerCase())) continue;

    const folderPath = join(directory, entry.name);
    let files;
    try {
      files = await listFlpFiles(folderPath);
    } catch {
      // One unreadable or disconnected child folder should not hide other projects.
      continue;
    }
    if (files.length === 0) continue;

    const latestFile = files.toSorted((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name))[0];
    folders.push({ name: entry.name, path: folderPath, files, latestFile });
  }

  return folders;
}

type LocationSummary =
  | { health: Extract<PathHealth, { status: "available" }>; projectCount: number; audioCount: number }
  | { health: Exclude<PathHealth, { status: "available" }>; projectCount: null; audioCount: null };

export async function scanLocationSummary(
  directory: string,
  ignoreFolders?: readonly string[],
): Promise<LocationSummary> {
  const health = await getPathHealth(directory);
  if (health.status !== "available") return { health, projectCount: null, audioCount: null };

  try {
    const [looseProjects, projectFolders, audioFiles] = await Promise.all([
      listFlpFiles(directory),
      listProjectFolders(directory, ignoreFolders),
      listAudioFiles(directory),
    ]);

    return { health, projectCount: looseProjects.length + projectFolders.length, audioCount: audioFiles.length };
  } catch {
    // A drive can disconnect or lose permissions between the health check and the scan.
    const currentHealth = await getPathHealth(directory);
    return {
      health:
        currentHealth.status === "available"
          ? { status: "inaccessible", message: "Could not finish scanning the folder. Try Refresh Counts." }
          : currentHealth,
      projectCount: null,
      audioCount: null,
    };
  }
}
