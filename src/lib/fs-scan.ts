import { PRIMARY_AUDIO_IGNORED_FOLDERS, scanLocationAudio } from "./audio-scanner.js";
import { getPathHealth, type PathHealth } from "./paths.js";
import { discoverProjectFiles, GLOBAL_IGNORED_FOLDERS } from "./project-scanner.js";

export {
  AUDIO_FILE_EXTENSIONS,
  listAudioFiles,
  listFlpFiles,
  PRIMARY_PROJECT_IGNORED_FOLDERS as PRIMARY_IGNORED_FOLDERS,
} from "./project-scanner.js";

export async function listProjectFolders(directory: string, ignoreFolders: readonly string[] = []) {
  const { folders } = await discoverProjectFiles(directory, 1, ignoreFolders);
  return folders.map(({ name, path, files, latestFile }) => ({ name, path, files, latestFile }));
}

type LocationSummary =
  | {
      health: Extract<PathHealth, { status: "available" }>;
      projectCount: number;
      audioCount: number;
      audioTruncated?: true;
    }
  | {
      health: Exclude<PathHealth, { status: "available" }>;
      projectCount: null;
      audioCount: null;
      audioTruncated?: never;
    };

// Calls without a project depth retain the original shallow summary. Manage Locations supplies its depth.
export async function scanLocationSummary(
  directory: string,
  ignoreFolders: readonly string[] = [],
  maxDepth?: number,
): Promise<LocationSummary> {
  const ignored = new Set(ignoreFolders.map((name) => name.toLowerCase()));
  const isPrimary = PRIMARY_AUDIO_IGNORED_FOLDERS.every((name) => ignored.has(name.toLowerCase()));
  const location = { id: directory, name: directory, path: directory };
  const audio = await scanLocationAudio(location, { isPrimary, maxDepth: maxDepth === undefined ? 0 : undefined });
  if (audio.health.status !== "available") return { health: audio.health, projectCount: null, audioCount: null };

  try {
    const scan = await discoverProjectFiles(directory, maxDepth ?? 1, [...GLOBAL_IGNORED_FOLDERS, ...ignoreFolders]);
    return {
      health: audio.health,
      projectCount: scan.looseFiles.length + scan.folders.length,
      audioCount: audio.files.length,
      ...(audio.truncated ? { audioTruncated: true } : {}),
    };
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
