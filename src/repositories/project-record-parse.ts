import { normalizeTags, type ProjectRecord } from "../models/project-record.js";

const UUID_PATTERN = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

// Stored paths are joined to a location root, so reject absolute paths and traversal segments.
function isRelativeProjectPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    (process.platform !== "win32" || (!value.includes("\\") && !/^[a-z]:/iu.test(value))) &&
    value.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

type StoredProjectRecord = Omit<ProjectRecord, "pinned"> & {
  pinned?: boolean;
  favorite?: boolean;
};

function isStoredProjectRecord(value: unknown): value is StoredProjectRecord {
  if (typeof value !== "object" || value === null) return false;

  const candidate = value as Record<string, unknown>;
  const hasValidPinFlag =
    typeof candidate.pinned === "boolean" ||
    (candidate.pinned === undefined && typeof candidate.favorite === "boolean");

  return (
    typeof candidate.id === "string" &&
    UUID_PATTERN.test(candidate.id) &&
    isNonEmptyString(candidate.locationId) &&
    isRelativeProjectPath(candidate.relativePath) &&
    isNonEmptyString(candidate.name) &&
    Array.isArray(candidate.tags) &&
    candidate.tags.every((tag: unknown) => typeof tag === "string") &&
    (candidate.note === undefined || typeof candidate.note === "string") &&
    hasValidPinFlag &&
    typeof candidate.updatedAt === "number" &&
    Number.isFinite(candidate.updatedAt)
  );
}

export function parseProjectRecords(text: string, subject: string): ProjectRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${subject} is not valid JSON. It was left unchanged.`);
  }
  return validateProjectRecords(parsed, subject);
}

export function validateProjectRecords(value: unknown, subject: string): ProjectRecord[] {
  if (!Array.isArray(value) || !value.every(isStoredProjectRecord)) {
    throw new Error(`${subject} has an unexpected shape. It was left unchanged.`);
  }
  const ids = new Set(value.map(({ id }) => id.toLowerCase()));
  if (ids.size !== value.length) {
    throw new Error(`${subject} contains duplicate identities. It was left unchanged.`);
  }

  return value.map(({ id, locationId, relativePath, name, tags, note, pinned, favorite, updatedAt }) => ({
    id,
    locationId,
    relativePath,
    name,
    tags: normalizeTags(tags),
    ...(note !== undefined ? { note } : {}),
    pinned: pinned ?? favorite ?? false,
    updatedAt,
  }));
}
