# FL Studio for Raycast

Find, open, organize, preview, and share files from your FL Studio folders.

## Setup

1. Open the extension preferences in Raycast and set **FL Studio Projects Folder** to your main Projects folder.
2. Use **Manage Locations** to add any other folders you want to scan, including local copies of cloud folders and external drives.
3. Set FL Studio as the default app for `.flp` files so Raycast can open them directly.

The extension is Windows-first. It includes macOS code paths, but macOS runtime behavior is untested. To try the extension from a checkout, install Raycast, use Node.js 24, run `npm ci`, then run `npm run dev` to load the development commands in Raycast.

## Commands

| Command | What it does |
| --- | --- |
| **Open Latest Project** | Opens the most recently modified project across available locations and shows its BPM when readable. |
| **Search Projects** | Searches and filters projects, opens specific versions, shows metadata, and edits favorites, tags, notes, and collaborator assignments. Package or share a project from its action panel. |
| **Browse Audio** | Searches audio files, shows metadata, previews playback, opens the associated project, and copies or shares audio files. |
| **Manage Locations** | Adds, edits, and removes saved folders and shows their availability and project/audio counts. |
| **Manage Collaborators** | Stores names and email addresses and lists the projects assigned to each collaborator. |
| **Back up Extension Data** | Exports saved locations, collaborators, and project records to local JSON. |
| **Restore Extension Data** | Previews a backup and merges it into saved data or replaces saved data after confirmation. |

## Playback

**Play Preview** uses Windows PowerShell and the system media player on Windows, and `afplay` on macOS. Playback depends on installed codecs. Use **Stop Preview** to end playback, or **Open in Default App** for formats your system preview cannot play.

## Packaging and sharing

**Latest Version + Renders** includes the newest FLP and direct audio renders. **Full Project Folder** includes files in nested folders and skips `Backup`, `.git`, `node_modules`, and symbolic links. Either mode packages just the FLP for a loose-file project. ZIPs are saved under `Downloads` in your home directory. If a name is taken, the next copy gets ` (2)`, ` (3)`, and so on. The destination volume needs hard-link support, as on NTFS and APFS.

**Share with Collaborators** copies the ZIP or selected audio file to the clipboard and opens Gmail, your default mail app, or Discord. Paste the file into the compose window or Discord conversation yourself. Email opens with the selected recipients, subject, and message. In Discord, choose the conversation and enter your message there. The extension uses no sign-in, API integration, or tokens.

## Backup and privacy

Backups live in the `backups` folder under Raycast's extension support path. **Back up Extension Data** updates `fl-studio-backup.json` and keeps ten timestamped copies. Use the toast's reveal action to find the file or copy it to another machine. The support volume needs hard-link support for timestamped copies.

**Restore Extension Data** previews the locations, collaborators, and project records in a selected file. **Merge** updates matching IDs and skips a location if its path is already registered under another ID. **Replace** uses the backup's three lists. Restore saves a timestamped safety copy before updating data. Set the main Projects folder preference separately when moving machines. The backup contains settings and records only. Use packaging or a separate file backup for project files and audio.

Scanning, playback, ZIP creation, and backup run locally. The extension sends no telemetry and uploads no files. Opening Gmail or the default mail app passes your selected recipients, subject, and message to that compose window. You control any upload or send from that app.
