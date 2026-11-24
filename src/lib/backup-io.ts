import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Collaborator } from "../models/collaborator.js";
import { parseCollaboratorRecords } from "../repositories/collaborator-records.js";
import {
  BACKUP_FILENAME,
  LEGACY_BACKUP_FILENAME,
  parseBackupBundle,
  pruneList,
  timestampedName,
  type BackupBundle,
} from "./backup-bundle.js";
import { publishExclusive } from "./publish-file.js";

function hasCode(error: unknown, code: string) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

export async function readCollaboratorBackupFromPath(filePath: string): Promise<Collaborator[] | null> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (hasCode(error, "ENOENT")) return null;
    throw new Error(`Could not read collaborator backup at ${filePath}. Check access and try again.`, { cause: error });
  }

  return parseCollaboratorRecords(text, `Collaborator backup at ${filePath}`);
}

export async function writeCollaboratorBackupToPath(filePath: string, collaborators: readonly Collaborator[]) {
  try {
    await writeBackupFile(filePath, collaborators, true);
  } catch (error) {
    throw new Error(`Could not write collaborator backup at ${filePath}. Check access and try again.`, {
      cause: error,
    });
  }
}

// Write the full payload before replacing the managed latest file or publishing an exclusive snapshot.
async function writeBackupFile(filePath: string, value: unknown, replace: boolean) {
  const directory = dirname(filePath);
  await mkdir(directory, { recursive: true });
  const temporaryPath = join(directory, `.${randomUUID()}.tmp`);
  const file = await open(temporaryPath, "wx");
  try {
    try {
      await file.writeFile(`${JSON.stringify(value, null, 2)}\n`, "utf8");
    } finally {
      await file.close();
    }
    if (replace) await rename(temporaryPath, filePath);
    else await publishExclusive(temporaryPath, filePath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

export async function readBackupBundle(filePath: string): Promise<BackupBundle> {
  return parseBackupBundle(await readFile(filePath, "utf8"));
}

export async function latestBackupPath(directory: string): Promise<string | undefined> {
  const path = join(directory, BACKUP_FILENAME);
  try {
    if ((await stat(path)).isFile()) return path;
  } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
  }
  const [newest] = pruneList(await backupFileNames(directory), 0);
  return newest ? join(directory, newest) : undefined;
}

export async function readCollaboratorBackup(directory: string): Promise<Collaborator[] | null> {
  try {
    return (await readBackupBundle(join(directory, BACKUP_FILENAME))).collaborators;
  } catch (error) {
    const legacy = await readCollaboratorBackupFromPath(join(directory, LEGACY_BACKUP_FILENAME));
    if (legacy !== null || hasCode(error, "ENOENT")) return legacy;
    throw error;
  }
}

async function backupFileNames(directory: string): Promise<string[]> {
  try {
    const files = await readdir(directory, { withFileTypes: true });
    return files.filter((entry) => entry.isFile()).map(({ name }) => name);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return [];
    throw error;
  }
}

export async function writeBackupBundle(directory: string, bundle: BackupBundle, { safety = false } = {}) {
  const latest = join(directory, BACKUP_FILENAME);
  let time = Date.parse(bundle.exportedAt);
  let snapshot: string;
  for (;;) {
    snapshot = join(directory, timestampedName(new Date(time)));
    try {
      await writeBackupFile(snapshot, bundle, false);
      break;
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      time += 1000;
    }
  }
  if (!safety) await writeBackupFile(latest, bundle, true);

  const names = await backupFileNames(directory);
  // A safety copy must survive retention even if the system clock moved backwards.
  const old = safety
    ? pruneList(
        names.filter((name) => name !== basename(snapshot)),
        9,
      )
    : pruneList(names, 10);
  for (const name of old) await rm(join(directory, name), { force: true });
  return safety ? snapshot : latest;
}
