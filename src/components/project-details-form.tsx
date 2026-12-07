import { Action, ActionPanel, Form, showToast, Toast, useNavigation } from "@raycast/api";
import { useForm } from "@raycast/utils";
import { useRef, useState } from "react";
import type { ProjectRecordValues } from "../models/project-record.js";
import { errorMessage } from "../utils.js";

type ProjectDetailsFormProps = {
  projectName: string;
  record?: ProjectRecordValues;
  knownTags: string[];
  onSave: (values: ProjectRecordValues) => Promise<void>;
};

export function ProjectDetailsForm({ projectName, record, knownTags, onSave }: ProjectDetailsFormProps) {
  const { pop } = useNavigation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const { handleSubmit, itemProps } = useForm({
    initialValues: {
      pinned: record?.pinned ?? false,
      tags: record?.tags.join(", ") ?? "",
      note: record?.note ?? "",
    },
    onSubmit: async ({ pinned, tags, note }) => {
      if (submitting.current) return false;
      submitting.current = true;
      setIsSubmitting(true);
      try {
        await onSave({ pinned, tags: tags.split(","), note });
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

  const existingTagsHint = knownTags.length > 0 ? `Existing tags: ${knownTags.join(", ")}` : undefined;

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
      <Form.Checkbox label="Pinned" {...itemProps.pinned} />
      <Form.TextField
        title="Tags"
        placeholder="Comma-separated tags (e.g. loop, bounce)"
        info={existingTagsHint}
        {...itemProps.tags}
      />
      <Form.TextArea title="Note" {...itemProps.note} />
    </Form>
  );
}
