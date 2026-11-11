import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { PortraitInput } from "../../services/catalogue";
import { drawThumbnail, OUTPUT, type Transform } from "./geometry";
export interface Imported {
  token: string;
  source: string;
  preview: string;
  width: number;
  height: number;
  transform: Transform | null;
}
export interface CropSave {
  token: string;
  transform: Transform;
  png: number[];
}
export interface DraftCrop {
  image: Imported;
  transform: Transform;
}
export type ImportRequest =
  | { kind: "clipboard" }
  | { kind: "file"; path: string }
  | { kind: "bytes"; bytes: number[] }
  | { kind: "existing"; portraitId?: string; photoId?: string; token?: string };
export const importPhoto = (request: ImportRequest) =>
  invoke<Imported | null>("crop_import", request);
export const releasePhoto = (token: string) =>
  invoke<void>("crop_release", { token });
export function loadPhoto(path: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          "The image preview could not be loaded. Choose or paste the image again.",
        ),
      );
    img.src = convertFileSrc(path);
  });
}
export async function exportCrop(draft: DraftCrop): Promise<CropSave> {
  const original = await loadPhoto(draft.image.source);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT.width;
    canvas.height = OUTPUT.height;
    drawThumbnail(
      canvas,
      original,
      { width: original.naturalWidth, height: original.naturalHeight },
      draft.transform,
    );
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(new Error("Unable to render this thumbnail.")),
        "image/png",
      ),
    );
    return {
      token: draft.image.token,
      transform: draft.transform,
      png: Array.from(new Uint8Array(await blob.arrayBuffer())),
    };
  } finally {
    original.src = "";
  }
}
export async function commitCrop(
  draft: DraftCrop,
  target:
    | { id: string; album?: boolean; photoId?: string }
    | { input: PortraitInput },
) {
  return invoke<string>("crop_commit", {
    ...target,
    crop: await exportCrop(draft),
  });
}
