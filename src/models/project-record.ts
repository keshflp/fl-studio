export type ProjectRecord = {
  id: string;
  locationId: string;
  relativePath: string;
  name: string;
  tags: string[];
  note?: string;
  pinned: boolean;
  updatedAt: number;
};

export type ProjectRecordValues = Pick<ProjectRecord, "tags" | "note" | "pinned">;

export function normalizeTags(tags: readonly string[]): string[] {
  const normalized = tags.map((tag) => tag.trim().replace(/\s+/gu, " ").toLowerCase()).filter(Boolean);
  return [...new Set(normalized)].sort();
}

export function isEmptyRecord({ tags, note, pinned }: ProjectRecordValues): boolean {
  return tags.length === 0 && !note?.trim() && !pinned;
}
