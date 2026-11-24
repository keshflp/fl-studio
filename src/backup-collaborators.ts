import { showToast, Toast } from "@raycast/api";
import { loadCollaborators } from "./repositories/collaborators.js";
import { getCollaboratorsBackupPath, writeCollaboratorBackup } from "./backup.js";
import { errorMessage } from "./utils.js";

export default async function Command() {
  try {
    const collaborators = await loadCollaborators();
    await writeCollaboratorBackup(collaborators);
    const recordLabel = collaborators.length === 1 ? "record" : "records";
    await showToast({
      style: Toast.Style.Success,
      title: "Collaborators backed up",
      message: `${collaborators.length} ${recordLabel} saved to ${getCollaboratorsBackupPath()}`,
    });
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Could not back up collaborators",
      message: errorMessage(error),
    });
  }
}
