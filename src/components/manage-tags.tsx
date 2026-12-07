import { Action, ActionPanel, Color, Icon, List, showToast, Toast } from "@raycast/api";
import { useMemo, useState } from "react";
import { normalizeTags } from "../models/project-record.js";
import { errorMessage } from "../utils.js";

type ManageTagsProps = {
  projectName: string;
  initialTags: string[];
  knownTags: string[];
  onSaveTags: (tags: string[]) => Promise<void>;
};

export function ManageTags({ projectName, initialTags, knownTags, onSaveTags }: ManageTagsProps) {
  const [selectedTags, setSelectedTags] = useState<string[]>(() => normalizeTags(initialTags));
  const [searchText, setSearchText] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const allTags = useMemo(() => normalizeTags([...knownTags, ...selectedTags]), [knownTags, selectedTags]);
  const [normalizedQuery] = useMemo(() => normalizeTags([searchText]), [searchText]);
  const filteredTags = useMemo(() => {
    if (!normalizedQuery) return allTags;
    return allTags.filter((tag) => tag.includes(normalizedQuery));
  }, [allTags, normalizedQuery]);
  const canCreate = Boolean(normalizedQuery) && !allTags.includes(normalizedQuery);

  async function commit(nextTags: string[], successMessage?: string) {
    setIsSaving(true);
    try {
      const normalized = normalizeTags(nextTags);
      await onSaveTags(normalized);
      setSelectedTags(normalized);
      if (successMessage) {
        await showToast({ style: Toast.Style.Success, title: successMessage });
      }
    } catch (error) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not update tags",
        message: errorMessage(error),
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <List
      isLoading={isSaving}
      navigationTitle={`Tags for ${projectName}`}
      searchBarPlaceholder="Search or type a new tag..."
      searchText={searchText}
      filtering={false}
      onSearchTextChange={setSearchText}
    >
      {canCreate && (
        <List.Section title="New Tag">
          <List.Item
            id={`create:${normalizedQuery}`}
            icon={{ source: Icon.PlusCircle, tintColor: Color.Green }}
            title={`Create "${normalizedQuery}"`}
            subtitle="Add tag to project"
            actions={
              <ActionPanel>
                <Action
                  title={`Create & Add "${normalizedQuery}"`}
                  icon={Icon.Plus}
                  onAction={async () => {
                    await commit([...selectedTags, normalizedQuery], `Added tag "${normalizedQuery}"`);
                    setSearchText("");
                  }}
                />
              </ActionPanel>
            }
          />
        </List.Section>
      )}
      {filteredTags.length > 0 && (
        <List.Section title="Tags" subtitle={`${selectedTags.length} selected`}>
          {filteredTags.map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <List.Item
                key={tag}
                id={tag}
                icon={active ? { source: Icon.CheckCircle, tintColor: Color.Green } : Icon.Circle}
                title={tag}
                accessories={active ? [{ tag: "Selected" }] : []}
                actions={
                  <ActionPanel>
                    <Action
                      title={active ? "Remove Tag" : "Add Tag"}
                      icon={active ? Icon.MinusCircle : Icon.PlusCircle}
                      onAction={() =>
                        commit(
                          active ? selectedTags.filter((item) => item !== tag) : [...selectedTags, tag],
                          active ? `Removed tag "${tag}"` : `Added tag "${tag}"`,
                        )
                      }
                    />
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      )}
      {!canCreate && filteredTags.length === 0 && (
        <List.EmptyView
          icon={Icon.Tag}
          title="No tags yet"
          description="Type a tag name above and press Enter to create your first tag."
        />
      )}
    </List>
  );
}
