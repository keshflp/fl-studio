import { Action, ActionPanel, Form, showToast, Toast, useNavigation } from "@raycast/api";
import { useForm } from "@raycast/utils";
import { Collaborator, CollaboratorFormValues } from "../models/collaborator.js";
import { useRef, useState } from "react";
import { errorMessage } from "../utils.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type CollaboratorFormProps = {
  collaborator?: Collaborator;
  collaborators: Collaborator[];
  onSave: (values: CollaboratorFormValues) => Promise<void>;
};

export function CollaboratorForm({ collaborator, collaborators, onSave }: CollaboratorFormProps) {
  const { pop } = useNavigation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const isEditing = collaborator !== undefined;

  const { handleSubmit, itemProps } = useForm<CollaboratorFormValues>({
    initialValues: {
      name: collaborator?.name ?? "",
      email: collaborator?.email ?? "",
    },
    validation: {
      name: (value) => (value?.trim() ? undefined : "Name is required"),
      email: (value) => {
        const email = value?.trim();
        if (!email) return "Email is required";
        if (!EMAIL_PATTERN.test(email)) return "Enter a valid email";

        const normalized = email.toLowerCase();
        const duplicate = collaborators.some(
          (item) => item.id !== collaborator?.id && item.email.trim().toLowerCase() === normalized,
        );
        return duplicate ? "A collaborator with this email already exists" : undefined;
      },
    },
    onSubmit: async (values) => {
      if (submitting.current) return false;
      submitting.current = true;
      setIsSubmitting(true);

      try {
        await onSave({ name: values.name.trim(), email: values.email.trim() });
        await showToast({
          style: Toast.Style.Success,
          title: isEditing ? "Updated collaborator" : "Added collaborator",
        });
        pop();
      } catch (error) {
        await showToast({
          style: Toast.Style.Failure,
          title: isEditing ? "Failed to update collaborator" : "Failed to add collaborator",
          message: errorMessage(error),
        });
        return false;
      } finally {
        submitting.current = false;
        setIsSubmitting(false);
      }
    },
  });

  return (
    <Form
      isLoading={isSubmitting}
      navigationTitle={isEditing ? "Edit Collaborator" : "Add Collaborator"}
      actions={
        <ActionPanel>
          <Action.SubmitForm title={isEditing ? "Save Changes" : "Add Collaborator"} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField title="Name" placeholder="Ava Stone" autoFocus {...itemProps.name} />
      <Form.TextField title="Email" placeholder="ava@example.com" {...itemProps.email} />
    </Form>
  );
}
