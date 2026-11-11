import { invoke } from "@tauri-apps/api/core";
import { runWorkspaceTask } from "../workspace/pending";
import type { Board, BoardView } from "./model";
export const director = {
  load: () => invoke<BoardView[]>("director_load"),
  save: (document: Board, revision: number) =>
    runWorkspaceTask(() =>
      invoke<BoardView>("director_save", { document, revision }),
    ),
  history: (id: string, revision: number, redo: boolean) =>
    runWorkspaceTask(() =>
      invoke<BoardView>("director_history", { id, revision, redo }),
    ),
  remove: (id: string, revision: number) =>
    runWorkspaceTask(() => invoke<void>("director_delete", { id, revision })),
  image: (path: string) =>
    runWorkspaceTask(() => invoke<string>("director_image", { path })),
};
