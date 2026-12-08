# FL Studio for Raycast

Find, open, and preview FL Studio projects and audio files on macOS and Windows.

## Commands

| Command | What it does |
| --- | --- |
| **Open Latest Project** | Opens the most recently modified `.flp` across your locations. |
| **Search Projects** | Searches and filters projects with a dedicated **Pinned** section, opens project directories (`Cmd+Enter` / `Ctrl+Enter`) or project audio (`Cmd+G` / `Ctrl+G`), opens specific `.flp` versions, inspects `.flp` metadata, and organizes projects with pins and custom tags. |
| **Browse Audio** | Recursively searches audio files with Clipboard-History-style actions (`Enter` pastes to the active app, `Cmd+Enter` copies to clipboard, `Opt+Enter` pastes and keeps Raycast open), opens in the default app or Quick Look (`Cmd+Y`), and jumps directly to the associated project. |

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

- **macOS**: Native Raycast Quick Look (`Cmd+Y`) for inline audio playback and scrubbing.
- **Windows**: PowerShell WPF `MediaPlayer` (`Play Preview` / `Stop Preview` with `Ctrl+.`), plus `Open in Default App`.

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
