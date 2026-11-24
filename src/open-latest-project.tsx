import { openExtensionPreferences, showToast, Toast } from "@raycast/api"
import { errorMessage, getProjectsLocation, listFlpFiles, listProjectFolders, openProject } from "./utils.js"

export default async function Command() {
  try {
    const projectsPath = getProjectsLocation().path

    const [rootFiles, folders] = await Promise.all([
      listFlpFiles(projectsPath),
      listProjectFolders(projectsPath, [
        "Backup",
        "Templates",
        "Project bones"
      ])
    ])

    const latest = [
      ...rootFiles,
      ...folders.flatMap((folder) => folder.files)
    ].toSorted(
        (a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name)
      )[0]

    if (!latest) {
      throw new Error("No FLP files found in your Projects folder.")
    }

    await openProject(latest.path)
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Could not open project",
      message: errorMessage(error),
      primaryAction: {
        title: "Open Extension Preferences",
        onAction: openExtensionPreferences,
      }
    })
  }
}
