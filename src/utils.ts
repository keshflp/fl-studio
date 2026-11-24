import { closeMainWindow, getPreferenceValues, open } from "@raycast/api";
import { readdir, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { Location } from "./models/location.js";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

export async function listFlpFiles(directory: string) {
  const entries = await readdir(directory, { withFileTypes: true })

  const flpEntries = entries.filter(
    (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".flp")
  )

  return Promise.all(
    flpEntries.map(async (entry) => {
      const filePath = join(directory, entry.name)
      const { mtimeMs } = await stat(filePath)

      return {
        name: entry.name,
        path: filePath,
        modifiedAt: mtimeMs,
      }
    })
  )
}

const AUDIO_FILE_EXTENSIONS = new Set([
  ".wav",
  ".mp3",
  ".flac",
  ".ogg",
  ".oga",
  ".opus",
  ".aif",
  ".aiff",
  ".aifc",
  ".m4a",
  ".aac",
  ".wma"
])

export async function listAudioFiles(directory: string) {
  const entries = await readdir(directory, { withFileTypes: true })

  const audioEntries = entries.filter(
    (entry) =>
      entry.isFile() &&
      AUDIO_FILE_EXTENSIONS.has(extname(entry.name).toLowerCase())
  )

  return Promise.all(
    audioEntries.map(async (entry) => {
      const filePath = join(directory, entry.name)
      const { mtimeMs } = await stat(filePath)

      return {
        name: entry.name,
        path: filePath,
        modifiedAt: mtimeMs
      }
    })
  )
}

export async function listProjectFolders(directory: string, ignoreFolders: string[] = []) {
  const entries = await readdir(directory, { withFileTypes: true })
  const folders = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    if (ignoreFolders.some((name) => name.toLowerCase() === entry.name.toLowerCase())) continue;

    const folderPath = join(directory, entry.name)
    const files = await listFlpFiles(folderPath)
    if (files.length === 0) continue

    const latestFile = files.toSorted(
      (a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name)
    )[0]

    folders.push({
      name: entry.name,
      path: folderPath,
      files,
      latestFile
    })
  }

  return folders;
}

export async function openProject(filePath: string): Promise<void> {
  await open(filePath)
  await closeMainWindow()
}

export function getProjectsLocation(): Location {
  return {
    id: "fl-studio-projects",
    name: "FL Studio Projects",
    path: normalize(getPreferenceValues<Preferences>().projectsFolder),
    icon: "fl-studio"
  }
}
