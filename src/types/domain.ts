export type FolderStatus =
  | "unknown"
  | "available"
  | "missing"
  | "not_directory"
  | "permission_denied"
  | "drive_unavailable";

export interface Section {
  id: string;
  name: string;
  color: string;
  position: number;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Portrait {
  id: string;
  tagIds?: string[];
  sectionId: string;
  displayName: string;
  thumbnailPath: string | null;
  linkedFolderPath: string | null;
  notes: string;
  sortOrder: number;
  lastFolderStatus: FolderStatus | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ViewMode = { kind: "all" } | { kind: "focus"; sectionId: string };
