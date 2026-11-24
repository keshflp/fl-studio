import { posix } from "node:path";
import type { Collaborator } from "../models/collaborator.js";
import type { Location } from "../models/location.js";
import type { ProjectRecord } from "../models/project-record.js";
import { validateCollaboratorRecords } from "../repositories/collaborator-records.js";
import { validateLocationRecords } from "../repositories/location-records.js";
import { validateProjectRecords } from "../repositories/project-record-parse.js";
import { normalizePathForCompare } from "./paths.js";

export const BACKUP_FILENAME = "fl-studio-backup.json";
export const LEGACY_BACKUP_FILENAME = "collaborators-backup.json";
const BACKUP_FORMAT = "fl-studio-raycast-backup";
const BACKUP_VERSION = 1;

export type ExtensionData = { locations: Location[]; collaborators: Collaborator[]; projectRecords: ProjectRecord[] };
export type BackupBundle = ExtensionData & {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
};
export type RestoreMode = "merge" | "replace";

export function isForeignPath(targetPath: string, platform = process.platform): boolean {
  // A single leading slash is drive-relative on Windows, so require a drive or UNC prefix.
  if (platform === "win32") return !/^(?:[a-z]:[\\/]|\\\\|\/\/[^/])/iu.test(targetPath);
  return !posix.isAbsolute(targetPath);
}

export function foreignLocationCount(
  locations: readonly Pick<Location, "path">[],
  platform = process.platform,
): number {
  return locations.filter(({ path }) => isForeignPath(path, platform)).length;
}

export function createBackupBundle(data: ExtensionData, date = new Date()): BackupBundle {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: date.toISOString(), ...data };
}

export function parseBackupBundle(text: string): BackupBundle {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/u, ""));
  } catch {
    throw new Error("The backup is not valid JSON.");
  }
  if (typeof value !== "object" || value === null || !("format" in value) || value.format !== BACKUP_FORMAT) {
    throw new Error("This file is not an FL Studio extension backup.");
  }
  if (!("version" in value) || value.version !== BACKUP_VERSION) {
    throw new Error("This backup uses an unsupported format version.");
  }
  if (
    !("exportedAt" in value) ||
    typeof value.exportedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value.exportedAt) ||
    !Number.isFinite(Date.parse(value.exportedAt)) ||
    new Date(value.exportedAt.slice(0, 10)).toISOString().slice(0, 10) !== value.exportedAt.slice(0, 10)
  ) {
    throw new Error("The backup export date must be an ISO timestamp.");
  }

  return {
    format: value.format,
    version: value.version,
    exportedAt: value.exportedAt,
    locations: validateLocationRecords("locations" in value ? value.locations : undefined, "Locations in the backup"),
    collaborators: validateCollaboratorRecords(
      "collaborators" in value ? value.collaborators : undefined,
      "Collaborators in the backup",
    ),
    projectRecords: validateProjectRecords(
      "projectRecords" in value ? value.projectRecords : undefined,
      "Project records in the backup",
    ),
  };
}

export function mergeBundles(
  current: BackupBundle,
  incoming: BackupBundle,
  mode: RestoreMode,
  platform = process.platform,
) {
  if (mode === "replace") return { bundle: incoming, skippedLocations: 0 };

  const locations = new Map(current.locations.map((location) => [location.id, location]));
  const idsByPath = new Map<string, Set<string>>();
  for (const { id, path } of current.locations) {
    const key = normalizePathForCompare(path, platform);
    const ids = idsByPath.get(key) ?? new Set();
    ids.add(id);
    idsByPath.set(key, ids);
  }
  let skippedLocations = 0;
  for (const location of incoming.locations) {
    const key = normalizePathForCompare(location.path, platform);
    const ids = idsByPath.get(key) ?? new Set<string>();
    if (ids.size > Number(ids.has(location.id))) {
      skippedLocations++;
      continue;
    }

    const previous = locations.get(location.id);
    if (previous) idsByPath.get(normalizePathForCompare(previous.path, platform))?.delete(location.id);
    ids.add(location.id);
    idsByPath.set(key, ids);
    locations.set(location.id, location);
  }

  const collaborators = new Map([...current.collaborators, ...incoming.collaborators].map((item) => [item.id, item]));
  const records = new Map(
    [...current.projectRecords, ...incoming.projectRecords].map((item) => [item.id.toLowerCase(), item]),
  );
  return {
    bundle: {
      ...incoming,
      locations: [...locations.values()],
      collaborators: [...collaborators.values()],
      projectRecords: [...records.values()],
    },
    skippedLocations,
  };
}

export function timestampedName(date: Date): string {
  const iso = date.toISOString();
  return `fl-studio-backup-${iso.slice(0, 10).replaceAll("-", "")}-${iso.slice(11, 19).replaceAll(":", "")}.json`;
}

export function pruneList(names: string[], keep: number): string[] {
  return names
    .filter((name) => /^fl-studio-backup-\d{8}-\d{6}\.json$/u.test(name))
    .sort()
    .reverse()
    .slice(keep);
}
