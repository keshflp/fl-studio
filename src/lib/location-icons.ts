import { Icon, type Image } from "@raycast/api";
import type { Location } from "../models/location.js";

export const LOCATION_ICON_OPTIONS = [
  { value: "folder", title: "Folder", icon: Icon.Folder },
  { value: "fl-studio", title: "FL Studio", icon: "fl-studio.png" },
  { value: "google-drive", title: "Google Drive", icon: Icon.Cloud },
  { value: "onedrive", title: "OneDrive", icon: Icon.Cloud },
  { value: "icloud", title: "iCloud", icon: Icon.Cloud },
  { value: "dropbox", title: "Dropbox", icon: Icon.Box },
  { value: "hard-drive", title: "Hard Drive", icon: Icon.HardDrive },
  { value: "desktop", title: "Desktop", icon: Icon.Desktop },
  { value: "computer", title: "Computer", icon: Icon.ComputerChip },
  { value: "phone", title: "Phone", icon: Icon.Mobile },
  { value: "devices", title: "Devices", icon: Icon.Monitor },
  { value: "network", title: "Network", icon: Icon.Network },
  { value: "cloud", title: "Cloud", icon: Icon.Cloud },
  { value: "archive", title: "Archive", icon: Icon.Tray },
  { value: "trash", title: "Trash", icon: Icon.Trash },
] as const;

export function resolveLocationIcon(location: Pick<Location, "path" | "icon">, isAvailable = true): Image.ImageLike {
  const option = LOCATION_ICON_OPTIONS.find(({ value }) => value === location.icon);
  if (option && option.value !== "folder") return option.icon;
  return isAvailable ? { fileIcon: location.path } : Icon.Folder;
}

export function getLocationIconLabel(iconId?: string): string {
  return LOCATION_ICON_OPTIONS.find(({ value }) => value === iconId)?.title ?? "Folder";
}
