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
  | { health: Extract<PathHealth, { status: "available" }>; projectCount: number; audioCount: number }
  | { health: Exclude<PathHealth, { status: "available" }>; projectCount: null; audioCount: null };

// Manage Locations supplies the shared recursive depth. The default preserves the shallow summary API.
export async function scanLocationSummary(
  directory: string,
  ignoreFolders: readonly string[] = [],
  maxDepth = 1,
): Promise<LocationSummary> {
  const health = await getPathHealth(directory);
  if (health.status !== "available") return { health, projectCount: null, audioCount: null };

  try {
    const scan = await discoverProjectFiles(directory, maxDepth, [...GLOBAL_IGNORED_FOLDERS, ...ignoreFolders], true);
    return {
      health,
      projectCount: scan.looseFiles.length + scan.folders.length,
      audioCount: scan.rootAudioFiles.length,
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
