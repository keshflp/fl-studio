import { environment } from "@raycast/api";
import { join } from "node:path";

export function getBackupsDirectory(): string {
  return join(environment.supportPath, "backups");
}
