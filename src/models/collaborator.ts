import { randomUUID } from "node:crypto";

export type Collaborator = {
  id: string;
  name: string;
  email: string;
};

export type CollaboratorFormValues = Pick<Collaborator, "name" | "email">;

export function createCollaborator(values: CollaboratorFormValues): Collaborator {
  return { id: randomUUID(), ...values };
}
