import { invoke } from "@tauri-apps/api/core";
import type {
  ToolsAction,
  LinkChange,
  NameMatchReport,
  DuplicateReport,
  FaceIndexReport,
  FaceStatus,
  SemanticIndexReport,
  SemanticMatch,
  SemanticStatus,
} from "./types";
export const workspaceApi = {
  run: (action: ToolsAction) => invoke<string>("catalogue_tools", { action }),
  repairPreview: (oldRoot: string, newRoot: string) =>
    invoke<LinkChange[]>("preview_folder_repair", { oldRoot, newRoot }),
  folderNames: (parent: string) =>
    invoke<NameMatchReport>("preview_folder_names", { parent }),
  duplicates: (similar: boolean, people = false) =>
    invoke<DuplicateReport>("find_duplicates", { similar, people }),
  faceStatus: () => invoke<FaceStatus>("face_status"),
  faceIndex: () => invoke<FaceIndexReport>("face_index"),
  faceSimilar: (id: string, limit: number) =>
    invoke<SemanticMatch[]>("face_similar", { id, limit }),
  semanticStatus: () => invoke<SemanticStatus>("semantic_status"),
  semanticIndex: () => invoke<SemanticIndexReport>("semantic_index"),
  semanticSearch: (query: string, limit: number) =>
    invoke<SemanticMatch[]>("semantic_search", { query, limit }),
  semanticSimilar: (id: string, limit: number) =>
    invoke<SemanticMatch[]>("semantic_similar", { id, limit }),
  photoSources: (ids: string[], originals: boolean) =>
    invoke<{ id: string; path: string | null }[]>("contact_sheet_sources", {
      ids,
      originals,
    }),
  exportSheet: (input: {
    path: string;
    format: "pdf" | "png";
    paper: "a4" | "letter";
    pages: number[][];
  }) => invoke<void>("export_contact_sheet", { input }),
};
