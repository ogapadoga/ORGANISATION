import { Channel, invoke } from "@tauri-apps/api/core";
export interface ViewerEntry {
  id: string;
  name: string;
  extension: string;
  kind: "image" | "folder" | "psd" | "file";
  bytes: number;
  modified: number;
}
export interface ViewerListing {
  folder: string | null;
  parent: string | null;
  breadcrumbs: ViewerFolder[];
  entries: ViewerEntry[];
  selected: string | null;
  generation: number;
}
export interface ViewerFolder {
  name: string;
  path: string;
}
export interface ViewerFolderRoots {
  desktop: ViewerFolder | null;
  libraries: ViewerFolder[];
  oneDrive: ViewerFolder | null;
  drives: ViewerFolder[];
}
export interface ViewerPreview {
  id: string;
  data: string | null;
  error: string | null;
  folderImages?: string[];
}
export interface ViewerImage {
  path: string;
  name: string;
  width: number;
  height: number;
  bytes: number;
  preview?: { data: string; width: number; height: number };
  previewOnly?: boolean;
}
export interface ViewerDeleteReview {
  token: string;
  name: string;
  path: string;
  bytes: number;
}
export interface ViewerRecycled {
  listing: ViewerListing;
  name: string;
  count: number;
  deleteWarning: string | null;
  refreshWarning: string | null;
}
export const viewer = {
  load: (path?: string) =>
    invoke<ViewerListing>("viewer_load", { path: path ?? null }),
  folder: (id: string, generation: number) =>
    invoke<ViewerListing>("viewer_folder", { id, generation }),
  folderRoots: () => invoke<ViewerFolderRoots>("viewer_folder_roots"),
  subfolders: (path: string) =>
    invoke<ViewerFolder[]>("viewer_subfolders", { path }),
  thumbnails: async (
    ids: string[],
    generation: number,
    onPreview: (preview: ViewerPreview) => void,
  ) => {
    let finish!: () => void;
    const delivered = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await invoke<void>("viewer_stream_thumbnails", {
      ids,
      generation,
      onPreview: new Channel<ViewerPreview | null>((preview) => {
        if (preview === null) finish();
        else onPreview(preview);
      }),
    });
    // The IPC response can arrive before the last streamed thumbnail.
    await delivered;
  },
  image: (id: string, generation: number) =>
    invoke<ViewerImage>("viewer_image", {
      id,
      generation,
      previewSize: {
        width: Math.round(window.screen.width * window.devicePixelRatio),
        height: Math.round(window.screen.height * window.devicePixelRatio),
      },
    }),
  copyFiles: (ids: string[], generation: number) =>
    invoke<void>("viewer_copy_files", { ids, generation }),
  pasteFiles: (generation: number) =>
    invoke<{
      count: number;
      skipped: number;
      firstPath: string | null;
      firstError: string | null;
    }>("viewer_paste_files", { generation }),
  deleteReview: (ids: string[], generation: number) =>
    invoke<ViewerDeleteReview>("viewer_delete_review", { ids, generation }),
  recycle: (token: string) =>
    invoke<ViewerRecycled>("viewer_recycle", { token }),
  open: (path?: string) =>
    invoke<void>("open_image_viewer", { path: path ?? null }),
};
