import { showToast, Toast } from "@raycast/api";
import { loadCollaborators } from "./repositories/collaborators.js";
import { writeCollaboratorBackup } from "./backup.js";

export default async function Command() {
  const collaborators = await loadCollaborators();
  await writeCollaboratorBackup(collaborators);
  await showToast({
    style: Toast.Style.Success,
    title: "Collaborators backed up",
    message: `${collaborators.length} records saved to local-data/collaborators-backup.json`,
  });
}
