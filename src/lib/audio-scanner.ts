import type { Dirent } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import type { Location } from "../models/location.js";
import { getPathHealth, normalizePathForCompare, type PathHealth } from "./paths.js";
import { AUDIO_FILE_EXTENSIONS, GLOBAL_IGNORED_FOLDERS, PROJECT_DATA_IGNORED_FOLDERS } from "./project-scanner.js";

export const AUDIO_SCAN_DEPTH = 6;
export const AUDIO_SCAN_CAP = 5000;
const BATCH_SIZE = 8;
const MAX_AUDIO_IO = 16;
const GLOBAL_AUDIO_IGNORED_FOLDERS = new Set(GLOBAL_IGNORED_FOLDERS.map((name) => name.toLowerCase()));
// Built-in FL Studio Project Data Folder asset and housekeeping subfolders are skipped inside project
// folders so Browse Audio surfaces project bounces and custom subfolders rather than raw stems/takes:
// https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/songsettings_settings.htm
const PROJECT_AUDIO_IGNORED_FOLDERS = new Set([
  ...GLOBAL_AUDIO_IGNORED_FOLDERS,
  ...PROJECT_DATA_IGNORED_FOLDERS.map((name) => name.toLowerCase()),
]);
const PROJECT_AUDIO_IGNORED_WITHOUT_RENDERS = new Set([...PROJECT_AUDIO_IGNORED_FOLDERS, "renders"]);

export type AudioFile = {
  id: string;
  name: string;
  path: string;
  extension: string;
  size: number;
  modifiedAt: number;
  locationId: string;
  locationName: string;
  projectName?: string;
  projectFolder?: string;
  projectIsRoot?: boolean;
};

export type LocationAudioScan = { location: Location; health: PathHealth; files: AudioFile[]; truncated: boolean };

type AudioScanOptions = {
  isPrimary?: boolean;
  isProjectScope?: boolean;
  maxDepth?: number;
  cap?: number;
  scanRenders?: boolean;
};
type Directory = { path: string; canonicalPath: string; depth: number; projectFolder?: string };
type DirectoryListing = {
  directory: Directory;
  entries: Dirent[];
  fileProjectFolder?: string;
  projectIsRoot: boolean;
};

type Candidate = {
  path: string;
  name: string;
  extension: string;
  canonicalPath: string;
  fileProjectFolder?: string;
  projectIsRoot: boolean;
};

// Each location can have one batch in flight. Two batches can share the process across scans.
let activeAudioIo = 0;
const audioIoWaiters: (() => void)[] = [];

async function withAudioIo<T>(operation: () => Promise<T>): Promise<T> {
  if (activeAudioIo < MAX_AUDIO_IO) {
    activeAudioIo++;
  } else {
    await new Promise<void>((resolve) => audioIoWaiters.push(resolve));
  }
  try {
    return await operation();
  } finally {
    const waiter = audioIoWaiters.shift();
    if (waiter) waiter();
    else activeAudioIo--;
  }
}

async function statCandidate(candidate: Candidate, location: Location): Promise<AudioFile | undefined> {
  const info = await withAudioIo(() => stat(candidate.path)).catch(() => undefined);
  if (!info?.isFile()) return undefined;
  return {
    id: normalizePathForCompare(join(candidate.canonicalPath, candidate.name)),
    name: candidate.name,
    path: candidate.path,
    extension: candidate.extension,
    size: info.size,
    modifiedAt: info.mtimeMs,
    locationId: location.id,
    locationName: location.name,
    ...(candidate.fileProjectFolder
      ? {
          projectName: basename(candidate.fileProjectFolder),
          projectFolder: candidate.fileProjectFolder,
          ...(candidate.projectIsRoot ? { projectIsRoot: true } : {}),
        }
      : {}),
  };
}

function* audioCandidates(listings: readonly DirectoryListing[]): Generator<Candidate> {
  for (const { directory, entries, fileProjectFolder, projectIsRoot } of listings) {
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const extension = extname(entry.name).toLowerCase();
      if (!AUDIO_FILE_EXTENSIONS.has(extension)) continue;
      yield {
        path: join(directory.path, entry.name),
        name: entry.name,
        extension,
        canonicalPath: directory.canonicalPath,
        fileProjectFolder,
        projectIsRoot,
      };
    }
  }
}

// Promise.all preserves traversal order. Stop after the first valid file beyond the cap,
// leaving at most one batch of speculative stats even for a huge directory.
async function applyCandidates(
  candidates: Generator<Candidate>,
  files: AudioFile[],
  location: Location,
  cap: number,
): Promise<boolean> {
  for (;;) {
    const batch: Promise<AudioFile | undefined>[] = [];
    while (batch.length < BATCH_SIZE) {
      const next = candidates.next();
      if (next.done) break;
      batch.push(statCandidate(next.value, location));
    }
    if (!batch.length) return false;
    for (const file of await Promise.all(batch)) {
      if (!file) continue;
      if (files.length >= cap) return true;
      files.push(file);
    }
  }
}

export async function scanLocationAudio(
  location: Location,
  {
    isPrimary = false,
    isProjectScope = false,
    maxDepth = AUDIO_SCAN_DEPTH,
    cap = AUDIO_SCAN_CAP,
    scanRenders = true,
  }: AudioScanOptions = {},
): Promise<LocationAudioScan> {
  const health = await withAudioIo(() => getPathHealth(location.path));
  const files: AudioFile[] = [];
  if (health.status !== "available") return { location, health, files, truncated: false };

  const canonicalRoot = await withAudioIo(() => realpath(location.path)).catch(() => location.path);
  let queue: Directory[] = [
    {
      path: location.path,
      canonicalPath: canonicalRoot,
      depth: 0,
      ...(isProjectScope ? { projectFolder: location.path } : {}),
    },
  ];

  // Chunked breadth-first walk: readdir and stat use bounded shared I/O, while chunks are consumed in
  // queue order so traversal, file order, cap slicing and projectFolder grouping match the sequential walk.
  while (queue.length > 0) {
    const nextQueue: Directory[] = [];
    for (let offset = 0; offset < queue.length; offset += BATCH_SIZE) {
      const chunk = queue.slice(offset, offset + BATCH_SIZE);
      const reads = await Promise.all(
        chunk.map(async (directory) => ({
          directory,
          entries: await withAudioIo(() => readdir(directory.path, { withFileTypes: true })).catch(() => undefined),
        })),
      );
      const listings: DirectoryListing[] = [];
      for (const { directory, entries } of reads) {
        if (!entries) {
          if (directory.depth !== 0) continue;
          const currentHealth = await withAudioIo(() => getPathHealth(location.path));
          return {
            location,
            health:
              currentHealth.status === "available"
                ? { status: "inaccessible", message: "Could not finish scanning this folder." }
                : currentHealth,
            files,
            truncated: false,
          };
        }

        const hasProject = entries.some((entry) => entry.isFile() && extname(entry.name).toLowerCase() === ".flp");
        const fileProjectFolder = directory.projectFolder ?? (hasProject ? directory.path : undefined);
        const projectIsRoot = directory.depth === 0 && !isProjectScope && fileProjectFolder !== undefined;
        // A loose FLP at a location root does not make sibling project folders below it part of the root project.
        const childProjectFolder = directory.depth === 0 && !isProjectScope ? undefined : fileProjectFolder;
        const ignored =
          isPrimary || fileProjectFolder !== undefined
            ? scanRenders
              ? PROJECT_AUDIO_IGNORED_FOLDERS
              : PROJECT_AUDIO_IGNORED_WITHOUT_RENDERS
            : GLOBAL_AUDIO_IGNORED_FOLDERS;
        for (const entry of entries) {
          if (entry.isDirectory() && directory.depth < maxDepth && !ignored.has(entry.name.toLowerCase())) {
            nextQueue.push({
              path: join(directory.path, entry.name),
              canonicalPath: join(directory.canonicalPath, entry.name),
              depth: directory.depth + 1,
              projectFolder: childProjectFolder,
            });
          }
        }
        listings.push({ directory, entries, fileProjectFolder, projectIsRoot });
      }
      if (await applyCandidates(audioCandidates(listings), files, location, cap)) {
        return { location, health, files, truncated: true };
      }
    }
    queue = nextQueue;
  }
  return { location, health, files, truncated: false };
}

export async function scanAllLocationsAudio(
  locations: Location[],
  primaryLocationId: string,
  { scanRenders = true, isProjectScope = false }: { scanRenders?: boolean; isProjectScope?: boolean } = {},
): Promise<LocationAudioScan[]> {
  const ordered = locations.toSorted((a, b) => Number(b.id === primaryLocationId) - Number(a.id === primaryLocationId));
  const seenRoots = new Set<string>();
  const uniqueLocations = ordered.filter(({ path }) => {
    const id = normalizePathForCompare(path);
    if (seenRoots.has(id)) return false;
    seenRoots.add(id);
    return true;
  });
  const scans = await Promise.all(
    uniqueLocations.map((location) =>
      scanLocationAudio(location, {
        isPrimary: location.id === primaryLocationId,
        isProjectScope,
        scanRenders,
      }),
    ),
  );

  const seenFiles = new Set<string>();
  return scans.map((scan) => ({
    ...scan,
    files: scan.files.filter(({ id }) => {
      if (seenFiles.has(id)) return false;
      seenFiles.add(id);
      return true;
    }),
  }));
}
