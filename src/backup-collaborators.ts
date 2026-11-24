import { showToast, Toast } from "@raycast/api";
import { backUpExtensionData } from "./repositories/extension-data.js";
import { errorMessage, revealFileAction } from "./utils.js";

export default async function Command() {
  try {
    const path = await backUpExtensionData();
    await showToast({
      style: Toast.Style.Success,
      title: "Extension data backed up",
      message: path,
      primaryAction: revealFileAction(path),
    });
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Could not back up extension data",
      message: errorMessage(error),
    });
  }
}
