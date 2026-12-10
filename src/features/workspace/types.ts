export interface HistoryEntry {
  id: string;
  label: string;
  applied: boolean;
  createdAt: string;
}
export interface TrashEntry {
  id: string;
  displayName: string;
  sectionId: string;
  thumbnailPath: string | null;
  deletedAt: string;
  expiresAt: string;
}
export interface CustomField {
  id: string;
  name: string;
  kind: "text" | "date" | "number";
}
export interface SavedView {
  id: string;
  name: string;
  kind: "view" | "filter";
  value: unknown;
}
export interface WorkspaceSnapshot {
  history: HistoryEntry[];
  trash: TrashEntry[];
  fields: CustomField[];
  values: Record<string, Record<string, string>>;
  shortlist: string[];
  views: SavedView[];
}
export const emptyWorkspace: WorkspaceSnapshot = {
  history: [],
  trash: [],
  fields: [],
  values: {},
  shortlist: [],
  views: [],
};
export interface Filters {
  photo: "any" | "missing" | "present";
  unnamed: boolean;
  folder: "any" | "unlinked" | "unavailable" | "available" | "unknown";
  tags: string[];
  tagMode: "all" | "any";
  untagged: boolean;
  days: number;
  fieldId: string;
  fieldValue: string;
  shortlist: boolean;
}
export const defaultFilters: Filters = {
  photo: "any",
  unnamed: false,
  folder: "any",
  tags: [],
  tagMode: "all",
  untagged: false,
  days: 0,
  fieldId: "",
  fieldValue: "",
  shortlist: false,
};
export interface ViewState {
  cataloguePage?: string;
  framed?: boolean;
  page: "portraits" | "tags";
  tagId: string | null;
  focus: string | null;
  query: string;
  size: number;
  left: number;
  top: number;
  filters: Filters;
  tagSource?: string;
  tagSecondary?: string;
  tagSort?: string;
}
export type ToolTab =
  | "history"
  | "trash"
  | "bulk"
  | "filters"
  | "links"
  | "duplicates"
  | "visual"
  | "views"
  | "compare"
  | "fields"
  | "export";
export interface BulkEdit {
  ids: string[];
  sectionId?: string;
  tagIds?: string[];
  tagMode?: "add" | "remove" | "replace";
  namePrefix?: string;
  start?: number;
  appendNotes?: string;
  fields?: Record<string, string>;
}
export interface LinkChange {
  kind: "portrait" | "secondary" | "board";
  id: string;
  name: string;
  /** Null only for a portrait or Board item that has no folder yet. */
  previous: string | null;
  path: string;
}
export interface NameMatchReport {
  changes: LinkChange[];
  already: number;
  unmatched: string[];
  unused: string[];
  ambiguous: string[];
  unreadable: string[];
}
export interface MergeCandidate {
  name: string;
  cover: string | null;
  folder: string | null;
  notes: string;
  fields: Record<string, string>;
  links: Record<string, [string, string]>;
}
export interface MergeChoices {
  expected: Record<string, MergeCandidate>;
  nameId: string;
  coverId: string;
  defaultFolder: string | null;
  fields: Record<string, string>;
}
export type ToolsAction =
  | { kind: "move"; ids: string[]; sectionId: string; beforeId: string | null }
  | {
      kind: "reorderTag";
      ids: string[];
      tagId: string;
      beforeId: string | null;
    }
  | { kind: "undo" | "redo" }
  | { kind: "restore"; id: string; destination: string }
  | { kind: "purge"; id: string }
  | { kind: "trash"; ids: string[] }
  | { kind: "bulk"; edit: BulkEdit }
  | {
      kind: "saveField";
      id: string | null;
      name: string;
      fieldType: CustomField["kind"];
    }
  | { kind: "deleteField"; id: string }
  | { kind: "saveFields"; portraitId: string; values: Record<string, string> }
  | { kind: "shortlist"; ids: string[] }
  | {
      kind: "saveView";
      id: string | null;
      name: string;
      viewType: "view" | "filter";
      value: ViewState | Filters;
    }
  | { kind: "deleteView"; id: string }
  | { kind: "repairLinks"; changes: LinkChange[] }
  | { kind: "linkByName"; changes: LinkChange[] }
  | {
      kind: "merge";
      keepId: string;
      otherIds: string[];
      choices?: MergeChoices;
    };
export interface DuplicateGroup {
  kind: "exact" | "folder" | "similar" | "person";
  ids: string[];
}
export interface DuplicateReport {
  groups: DuplicateGroup[];
  scanned: number;
  skipped: number;
  /** Portraits with an indexed face compared for "same person", when requested. */
  faces?: number | null;
}
export interface SemanticStatus {
  modelAvailable: boolean;
  modelDir: string;
  /** The model in use, e.g. MobileCLIP2-S2. */
  modelName: string;
  indexed: number;
  total: number;
}
export interface FaceStatus {
  modelAvailable: boolean;
  modelPath: string;
  /** Portraits whose current photo has been checked for a face. */
  checked: number;
  faces: number;
  total: number;
}
export interface FaceIndexReport {
  added: number;
  faces: number;
  skipped: number;
  total: number;
}
export interface SemanticIndexReport {
  added: number;
  indexed: number;
  skipped: number;
  total: number;
}
export interface SemanticMatch {
  id: string;
  score: number;
}
