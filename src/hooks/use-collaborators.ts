import { useCallback, useEffect, useState } from "react";
import { Collaborator, CollaboratorFormValues, createCollaborator } from "../models/collaborator.js";
import { loadCollaborators, saveCollaborators } from "../repositories/collaborators.js";

export function useCollaborators() {
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState<Error>();

  const reload = useCallback(async () => {
    setIsLoading(true);
    setIsReady(false);
    setLoadError(undefined);

    try {
      const loaded = await loadCollaborators();
      setCollaborators(loaded);
      setIsReady(true);
    } catch (error: unknown) {
      setLoadError(error instanceof Error ? error : new Error("Could not load collaborators"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const commit = useCallback(
    async (next: Collaborator[]) => {
      if (!isReady) throw new Error("Collaborators are not ready to be changed");
      await saveCollaborators(next);
      setCollaborators(next);
    },
    [isReady],
  );

  const addCollaborator = useCallback(
    async (values: CollaboratorFormValues) => {
      await commit([...collaborators, createCollaborator(values)]);
    },
    [collaborators, commit],
  );

  const updateCollaborator = useCallback(
    async (id: string, values: CollaboratorFormValues) => {
      if (!collaborators.some((item) => item.id === id)) {
        throw new Error("That collaborator no longer exists");
      }
      await commit(collaborators.map((item) => (item.id === id ? { ...item, ...values } : item)));
    },
    [collaborators, commit],
  );

  const removeCollaborator = useCallback(
    async (id: string) => {
      if (!collaborators.some((item) => item.id === id)) {
        throw new Error("That collaborator no longer exists");
      }
      await commit(collaborators.filter((item) => item.id !== id));
    },
    [collaborators, commit],
  );

  return {
    collaborators,
    isLoading,
    isReady,
    loadError,
    reload,
    addCollaborator,
    updateCollaborator,
    removeCollaborator,
  };
}
