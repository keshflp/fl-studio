import { environment } from "@raycast/api";
import { join } from "node:path";
import { readCollaboratorBackupFromPath, writeCollaboratorBackupToPath } from "./lib/backup-io.js";
import type { Collaborator } from "./models/collaborator.js";

export function getCollaboratorsBackupPath(): string {
  return join(environment.supportPath, "backups", "collaborators-backup.json");
}

export function readCollaboratorBackup(): Promise<Collaborator[] | null> {
  return readCollaboratorBackupFromPath(getCollaboratorsBackupPath());
}

export function writeCollaboratorBackup(collaborators: Collaborator[]): Promise<void> {
  return writeCollaboratorBackupToPath(getCollaboratorsBackupPath(), collaborators);
}
