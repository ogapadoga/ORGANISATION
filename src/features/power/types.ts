import type { Portrait } from "../../types/domain";
export type Decision = "undecided" | "pick" | "reject";
export interface Review {
  portrait_id: string;
  rating: number;
  decision: Decision;
}
export interface Project {
  id: string;
  name: string;
  notes: string;
}
export interface ProjectRound {
  id: string;
  project_id: string;
  name: string;
}
export interface RoundMember {
  id: string;
  name: string;
  rating: number;
  decision: Decision;
  notes: string;
}
export interface Member extends Review {
  project_id: string;
  position: number;
  notes: string;
}
export interface AlbumPhoto {
  id: string;
  portrait_id: string;
  label: string;
  source_path: string;
  thumbnail_path: string;
  transform_json: string;
  position: number;
}
export interface FolderLink {
  id: string;
  portrait_id: string;
  label: string;
  path: string;
}
export interface FieldRange {
  fieldId: string;
  min: string;
  max: string;
}
export interface RoomRule {
  fieldRanges: FieldRange[];
  excludedTagIds: string[];
  query: string;
  minRating: number;
  decision: "any" | Decision;
  tagIds: string[];
  tagMode: "all" | "any";
  folder: "any" | "available" | "unavailable" | "unlinked";
  projectId: string | null;
}
export interface SmartRoom {
  id: string;
  name: string;
  rule_json: string;
  colour: string;
}
export interface IntakeBatch {
  id: string;
  root: string;
  section_id: string;
  created_at: string;
}
export interface IntakeEntry {
  id: string;
  batch_id: string;
  path: string;
  fingerprint: string;
  status: "pending" | "imported" | "skipped" | "error";
  error: string;
  portrait_id: string | null;
}
export interface Colour {
  portrait_id: string;
  thumbnail_path: string;
  colour: string;
}
export interface PowerData {
  projects: Project[];
  project_rounds: ProjectRound[];
  project_board_items: { project_id: string; board_id: string }[];
  portrait_photos: AlbumPhoto[];
  portrait_links: FolderLink[];
  portrait_reviews: Review[];
  project_people: Member[];
  smart_rooms: SmartRoom[];
  intake_batches: IntakeBatch[];
  intake_entries: IntakeEntry[];
  image_colours: Colour[];
}
export const emptyPower: PowerData = {
  projects: [],
  project_rounds: [],
  project_board_items: [],
  portrait_photos: [],
  portrait_links: [],
  portrait_reviews: [],
  project_people: [],
  smart_rooms: [],
  intake_batches: [],
  intake_entries: [],
  image_colours: [],
};
export const emptyRule: RoomRule = {
  fieldRanges: [],
  excludedTagIds: [],
  query: "",
  minRating: 0,
  decision: "any",
  tagIds: [],
  tagMode: "all",
  folder: "any",
  projectId: null,
};
export interface SheetRow {
  id: string;
  previousName: string | null;
  previous: {
    sectionId: string;
    folder: string | null;
    notes: string;
    tags: string[];
    fields: Record<string, string>;
  } | null;
  name: string;
  sectionId: string;
  folder: string | null;
  notes: string;
  tags: string[];
  fields: Record<string, string>;
}
export type PowerAction =
  | {
      kind: "review";
      portraitId: string;
      projectId: string | null;
      rating: number;
      decision: Decision;
      notes: string;
    }
  | {
      kind: "projectBoard";
      projectId: string;
      boardId: string;
      attached: boolean;
    }
  | { kind: "saveRound"; id: string; projectId: string; name: string }
  | { kind: "project"; id: string | null; name: string; notes: string }
  | {
      kind:
        | "deleteProject"
        | "deleteRoom"
        | "deleteLink"
        | "defaultLink"
        | "deletePhoto"
        | "cover";
      id: string;
    }
  | { kind: "members"; projectId: string; ids: string[] }
  | {
      kind: "appendProjectSelection";
      projectId: string;
      newName: string | null;
      ids: string[];
    }
  | {
      kind: "link";
      id: string | null;
      portraitId: string;
      label: string;
      path: string;
    }
  | { kind: "photoLabel"; id: string; label: string }
  | {
      kind: "room";
      id: string | null;
      name: string;
      rule: RoomRule;
      colour: string;
    }
  | { kind: "sheet"; rows: SheetRow[] };
export interface MissingImage {
  entry: {
    kind: "cover" | "album";
    id: string;
    portrait: string;
    label: string;
    thumbnail: string | null;
    source: string | null;
    transform: string | null;
  };
  part: "source" | "thumbnail";
  path: string;
  rebuild: boolean;
  blocked: boolean;
}
export interface StorageReport {
  mediaBytes: number;
  mediaCount: number;
  backupBytes: number;
  databaseBytes: number;
  missing: number;
  affected: MissingImage[];
  unused: { name: string; bytes: number }[];
  removed: number;
}
export interface PowerContextValue {
  data: PowerData;
  linkedPortraitIds: ReadonlySet<string>;
  busy: boolean;
  error: string;
  refresh: () => Promise<void>;
  run: (action: PowerAction) => Promise<boolean>;
  task: <T>(action: () => Promise<T>, reload?: boolean) => Promise<T>;
  people: Portrait[];
}
