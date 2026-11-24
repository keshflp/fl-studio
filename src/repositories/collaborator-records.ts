import type { Collaborator } from "../models/collaborator.js";

function isCollaboratorRecord(value: unknown): value is Collaborator {
  if (typeof value !== "object" || value === null) return false;

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.name === "string" &&
    candidate.name.trim().length > 0 &&
    typeof candidate.email === "string" &&
    candidate.email.trim().length > 0
  );
}

export function parseCollaboratorRecords(text: string, subject: string): Collaborator[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${subject} is not valid JSON. It was left unchanged.`);
  }

  if (!Array.isArray(parsed) || !parsed.every(isCollaboratorRecord)) {
    throw new Error(`${subject} has an unexpected shape. It was left unchanged.`);
  }

  const ids = new Set(parsed.map((collaborator) => collaborator.id));
  if (ids.size !== parsed.length) {
    throw new Error(`${subject} contains duplicate identities. They were left unchanged.`);
  }

  return parsed;
}
