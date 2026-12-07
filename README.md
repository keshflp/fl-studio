# FL Studio for Raycast

Find, open, and preview FL Studio projects and audio files on macOS and Windows.

## Commands

| Command | What it does |
| --- | --- |
| **Open Latest Project** | Opens the most recently modified `.flp` across your locations and displays its BPM when readable. |
| **Search Projects** | Searches and filters projects, opens the latest or any saved version, inspects `.flp` metadata (BPM, FL Studio version, title, artist, genre, comments), and organizes projects with favorites, tags, and notes. |
| **Browse Audio** | Recursively searches audio files across your locations, inspects audio metadata, previews playback inline, opens the associated project, and copies files or paths. |

## Setup

Zero configuration is required for most FL Studio installs:

1. **Automatic folder detection** reads FL Studio's configured Projects / User data folder (from `~/Library/Preferences/Image-Line/reg.xml` on macOS or `HKCU\Software\Image-Line` in the Windows Registry) and falls back to `Documents/Image-Line/FL Studio/Projects`.
2. **Optional override**: If FL Studio's folder cannot be detected automatically—or you want a different primary folder—set **FL Studio Projects Folder** in Extension Preferences.
3. **Additional folders**: Open **Manage Locations** from the action panel inside **Search Projects** or **Browse Audio** to add external drives, cloud-synced folders, or sample libraries.
4. Make sure FL Studio is the default app for `.flp` files so Raycast can open projects directly.

### macOS Notes

- **Files & Folders permission**: If macOS blocks access to a folder (`EPERM` or `EACCES`), allow Raycast under **System Settings > Privacy & Security > Files and Folders**, then refresh.
- **Case-insensitive Unicode matching**: Location and project matching folds case and normalizes Unicode to NFC so projects stay linked cleanly on APFS.
- **iCloud Drive evicted files**: Metadata reads check for dataless files (`blocks === 0` and `size > 0`) before opening them and show **Not downloaded** instead of triggering silent downloads.

## Audio Preview

| OS | Player | Formats offered by **Play Preview** |
| --- | --- | --- |
| macOS | `/usr/bin/afplay` | `.wav`, `.aif`, `.aiff`, `.aifc`, `.mp3`, `.m4a`, `.aac`, `.flac` |
| Windows | PowerShell WPF `MediaPlayer` | `.wav`, `.aif`, `.aiff`, `.aifc`, `.flac`, `.mp3`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.wma` |

Use **Stop Preview** (`Cmd+.` on macOS / `Ctrl+.` on Windows) to stop playback, or **Open in Default App** for formats without inline preview.

## Privacy

All scanning, metadata parsing, and audio preview playback run locally. The extension stores locations and project organization data in Raycast local storage and sends no telemetry or network requests.

## Development

```sh
npm ci
npm run dev
```

Verify changes with:

```sh
npm test
npm run lint
npx tsc --noEmit
npm run build
```
