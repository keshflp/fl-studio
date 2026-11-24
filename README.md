# FL Studio for Raycast

Find, open, organize, preview, and share files from your FL Studio folders.

## Support Matrix

| OS | CPU | Raycast | FL Studio | Status |
| --- | --- | --- | --- | --- |
| Windows 11 | `x64` | Raycast for Windows (current) | Version to record during S9 | Primary platform for Rounds 1–5. Round 6 automated checks passed. S9 runtime acceptance **unverified**. |
| macOS `27.2` on `m4p` | Apple silicon (`arm64`, native target) | Raycast `2.13.1.0` | FL Studio 2026 `26.1.5.5384` (universal) | Round 6 target. Native `arm64` runtime acceptance **unverified** until S9. |
| macOS `10.15`–`13` or Intel Macs | Apple silicon or Intel | Untested | Untested with this extension | **Untested, not blocked**. |

The `m4p` versions are from the measured S0 baseline. Publishing requires all S9 macOS checks to pass for the manifest to retain `macOS` in `platforms`. See the [Round 6 acceptance checks](specs/round-6-macos-support/design.md#native-acceptance-isolated).

## Setup

1. Open the extension preferences in Raycast and set **FL Studio Projects Folder** to your main Projects folder.
2. Use **Manage Locations** to add any other folders you want to scan, including local copies of cloud folders and external drives.
3. Set FL Studio as the default app for `.flp` files so Raycast can open them directly.

To try the extension from a checkout, install Raycast, use Node.js 24, run `npm ci`, then run `npm run dev` to load the development commands in Raycast.

### macOS Setup

The typical FL Studio projects folder is `~/Documents/Image-Line/FL Studio/Projects`. If you need to set the default app for `.flp` files, select an FLP in Finder, open **Get Info > Open with**, choose FL Studio, then click **Change All**. Opening an FLP from Raycast remains **unverified** until S9. [Image-Line file settings](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/envsettings_files.htm)

- **Files & Folders permission**. If macOS blocks access to a folder (`EPERM` or `EACCES`), allow Raycast under **System Settings > Privacy & Security > Files and Folders**, then refresh. The permission flow in Raycast is **unverified** until S9.
- **Case-insensitive paths**. Image-Line states that “Case-sensitive file systems are not supported!” The extension folds case and normalizes NFC and NFD spellings to Unicode NFC when matching locations and project records on macOS. This prevents duplicate entries on case-insensitive APFS volumes. Runtime acceptance is **unverified** until S9. [Image-Line system requirements](https://support.image-line.com/action/knowledgebase?ans=82)
- **iCloud Drive and evicted files**. On macOS, metadata reads and packaging check for files evicted by Optimize Mac Storage (`blocks === 0` and `size > 0`) before opening them. Project and audio metadata show **Not downloaded**, and packaging stops with “Download the project in Finder first.” This avoids silently downloading the files. The file-stat condition was measured on `m4p`. The Raycast metadata and packaging flows remain **unverified** until S9.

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

| OS | Player | Formats offered by **Play Preview** |
| --- | --- | --- |
| Windows | PowerShell with WPF `MediaPlayer` | All scanned formats, subject to installed codecs. `.wav`, `.aif`, `.aiff`, `.aifc`, `.flac`, `.mp3`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.wma`. |
| macOS | `/usr/bin/afplay` | Core Audio formats `.wav`, `.aif`, `.aiff`, `.aifc`, `.mp3`, `.m4a`, `.aac`, `.flac`. **Play Preview** is hidden for `.ogg`, `.oga`, `.opus`, and `.wma`. Use **Open in Default App** for those formats. |

Use **Stop Preview** to end playback or **Open in Default App** if preview fails. On Windows, a WPF `MediaFailed` event closes the player and exits with an error. On either OS, a player that exits with an error during startup stops the preview and triggers a failure toast. Playback in Raycast remains **unverified** on both OSes until S9.

## Packaging and sharing

**Latest Version + Renders** includes the newest FLP and direct audio renders. **Full Project Folder** includes files in nested folders and skips `Backup`, `.git`, `node_modules`, and symbolic links. Either mode packages just the FLP for a loose-file project. ZIPs are saved under `Downloads` in your home directory. If a name is taken, the next copy gets ` (2)`, ` (3)`, and so on. The destination volume needs hard-link support, as on NTFS and APFS.

Full-folder ZIPs skip `.DS_Store`, AppleDouble `._*` files, and `Icon\r` (a name ending in a carriage return) on every platform. ZIP entry names use Unicode NFC so archives created on macOS extract with composed names on Windows. Native ZIP creation and extraction remain **unverified** until S9.

**Share with Collaborators** copies the ZIP or selected audio file to the clipboard and opens Gmail, your default mail app, or Discord. Paste the file into the compose window or Discord conversation, then send it yourself. Email opens with the selected recipients, subject, and message. In Discord, choose the conversation and enter your message there. The extension uses no sign-in, API integration, or tokens. Sharing in Raycast remains **unverified** until S9.

## Backup and privacy

Backups live in the `backups` folder under Raycast's extension support path. **Back up Extension Data** updates `fl-studio-backup.json` and keeps ten timestamped copies. Use the toast's reveal action to find the file or copy it to another machine. The support volume needs hard-link support for timestamped copies.

**Restore Extension Data** previews the locations, collaborators, and project records in a selected file. **Merge** updates matching IDs and skips a location if its path is already registered under another ID. **Replace** uses the backup's three lists. Restore saves a timestamped safety copy before updating data. Set the main Projects folder preference separately when moving machines. The backup contains settings and records only. Use packaging or a separate file backup for project files and audio.

When restoring a Windows backup on macOS or a macOS backup on Windows, the restore preview warns how many locations have paths from another OS. Restored locations keep their IDs, so tags and notes reconnect after you edit the paths. **Manage Locations** shows “Saved on another computer. Edit the path to reconnect.” The cross-OS restore flow in Raycast remains **unverified** until S9.

Scanning, playback, ZIP creation, and backup run locally. The extension sends no telemetry and uploads no files. Opening Gmail or the default mail app passes your selected recipients, subject, and message to that compose window. You control any upload or send from that app.
