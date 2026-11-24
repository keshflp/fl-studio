import { LocalStorage } from "@raycast/api";
import { Location } from "../models/location.js";

export const LOCATIONS_STORAGE_KEY = "locations:v1";

function isLocation(value: unknown): value is Location {
  if (typeof value !== "object" || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.trim().length > 0 &&
    typeof candidate.path === "string" &&
    candidate.path.trim().length > 0 &&
    (candidate.icon === undefined || typeof candidate.icon === "string")
  );
}

export async function loadLocations(): Promise<Location[] | undefined> {
  const stored = await LocalStorage.getItem<string>(LOCATIONS_STORAGE_KEY);
  if (stored === undefined) return undefined;
  if (typeof stored !== "string") {
    throw new Error("Stored location data is not text. It was left unchanged.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    throw new Error("Stored location data is not valid JSON. It was left unchanged.");
  }

  if (!Array.isArray(parsed) || !parsed.every(isLocation)) {
    throw new Error("Stored location data has an unexpected shape. It was left unchanged.");
  }

  const ids = new Set(parsed.map((location) => location.id));

  if (ids.size !== parsed.length) {
    throw new Error("Stored locations contain duplicate identities. They were left unchanged.");
  }

  return parsed;
}

export async function saveLocations(locations: Location[]): Promise<void> {
  await LocalStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(locations));
}
