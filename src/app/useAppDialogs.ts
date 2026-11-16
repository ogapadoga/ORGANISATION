import { useMemo, useReducer } from "react";
import type { Portrait, Section } from "../types/domain";
import type { DeleteReview } from "../features/delete-all/types";
interface DialogState {
  tagging: Portrait | null;
  profileId: string | null;
  editing: Portrait | null | undefined;
  settings: boolean;
  adjusting: Portrait | null;
  deletingCategory: Section | null;
  renamingCategory: Section | null;
  deleting: Portrait | null;
  deleteReview: DeleteReview | null;
  commandsOpen: boolean;
}
const initial: DialogState = {
  tagging: null,
  profileId: null,
  editing: undefined,
  settings: false,
  adjusting: null,
  deletingCategory: null,
  renamingCategory: null,
  deleting: null,
  deleteReview: null,
  commandsOpen: false,
};
type Action = {
  [K in keyof DialogState]: { key: K; value: DialogState[K] };
}[keyof DialogState];
function reducer(state: DialogState, action: Action): DialogState {
  return { ...state, [action.key]: action.value };
}
export function useAppDialogs() {
  const [state, dispatch] = useReducer(reducer, initial);
  const setters = useMemo(
    () => ({
      setTagging: (value: DialogState["tagging"]) =>
        dispatch({ key: "tagging", value }),
      setProfileId: (value: DialogState["profileId"]) =>
        dispatch({ key: "profileId", value }),
      setEditing: (value: DialogState["editing"]) =>
        dispatch({ key: "editing", value }),
      setSettings: (value: DialogState["settings"]) =>
        dispatch({ key: "settings", value }),
      setAdjusting: (value: DialogState["adjusting"]) =>
        dispatch({ key: "adjusting", value }),
      setDeletingCategory: (value: DialogState["deletingCategory"]) =>
        dispatch({ key: "deletingCategory", value }),
      setRenamingCategory: (value: DialogState["renamingCategory"]) =>
        dispatch({ key: "renamingCategory", value }),
      setDeleting: (value: DialogState["deleting"]) =>
        dispatch({ key: "deleting", value }),
      setDeleteReview: (value: DialogState["deleteReview"]) =>
        dispatch({ key: "deleteReview", value }),
      setCommandsOpen: (value: DialogState["commandsOpen"]) =>
        dispatch({ key: "commandsOpen", value }),
    }),
    [],
  );
  return { ...state, ...setters };
}
