import { Action, ActionPanel, Form, showToast, Toast, useNavigation } from "@raycast/api";
import { useForm } from "@raycast/utils";
import { useRef, useState } from "react";
import type { Collaborator } from "../models/collaborator.js";
import type { ProjectRecordValues } from "../models/project-record.js";
import { errorMessage } from "../utils.js";

type ProjectDetailsFormProps = {
  projectName: string;
  record?: ProjectRecordValues;
  knownTags: string[];
  collaborators: Collaborator[];
  onSave: (values: ProjectRecordValues) => Promise<void>;
};

export function ProjectDetailsForm({ projectName, record, knownTags, collaborators, onSave }: ProjectDetailsFormProps) {
  const { pop } = useNavigation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const { handleSubmit, itemProps } = useForm({
    initialValues: {
      favorite: record?.favorite ?? false,
      tags: record?.tags ?? [],
      newTags: "",
      collaboratorIds: collaborators.filter(({ id }) => record?.collaboratorIds.includes(id)).map(({ id }) => id),
      note: record?.note ?? "",
    },
    onSubmit: async ({ favorite, tags, newTags, collaboratorIds, note }) => {
      if (submitting.current) return false;
      submitting.current = true;
      setIsSubmitting(true);
      try {
        await onSave({ favorite, tags: [...tags, ...newTags.split(",")], collaboratorIds, note });
      } catch (error) {
        await showToast({
          style: Toast.Style.Failure,
          title: "Could not save project details",
          message: errorMessage(error),
        });
        return false;
      } finally {
        submitting.current = false;
        setIsSubmitting(false);
      }
      pop();
    },
  });

  return (
    <Form
      isLoading={isSubmitting}
      navigationTitle={`Edit Details for ${projectName}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save Project Details" onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.Checkbox label="Favorite" {...itemProps.favorite} />
      <Form.TagPicker title="Tags" {...itemProps.tags}>
        {knownTags.map((tag) => (
          <Form.TagPicker.Item key={tag} value={tag} title={tag} />
        ))}
      </Form.TagPicker>
      <Form.TextField title="New Tags" placeholder="Comma separated" {...itemProps.newTags} />
      <Form.TagPicker title="Collaborators" {...itemProps.collaboratorIds}>
        {collaborators.map(({ id, name }) => (
          <Form.TagPicker.Item key={id} value={id} title={name} />
        ))}
      </Form.TagPicker>
      <Form.TextArea title="Note" {...itemProps.note} />
    </Form>
  );
}
