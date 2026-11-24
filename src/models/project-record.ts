export type ProjectRecord = {
  id: string;
  locationId: string;
  relativePath: string;
  name: string;
  tags: string[];
  note?: string;
  favorite: boolean;
  collaboratorIds: string[];
  updatedAt: number;
};

export type ProjectRecordValues = Pick<ProjectRecord, "tags" | "note" | "favorite" | "collaboratorIds">;

export const DEFAULT_TAGS = ["starter", "loop", "placed", "wip", "finished"] as const;

export function normalizeTags(tags: readonly string[]): string[] {
  const normalized = tags.map((tag) => tag.trim().replace(/\s+/gu, " ").toLowerCase()).filter(Boolean);
  return [...new Set(normalized)].sort();
}

export function isEmptyRecord({ tags, note, favorite, collaboratorIds }: ProjectRecordValues): boolean {
  return tags.length === 0 && !note?.trim() && !favorite && collaboratorIds.length === 0;
}
