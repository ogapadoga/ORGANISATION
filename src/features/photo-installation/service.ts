import { invoke } from "@tauri-apps/api/core";
import { freshTransform } from "../thumbnail/geometry";
import { commitCrop, importPhoto, releasePhoto } from "../thumbnail/service";
import { runWorkspaceTask } from "../workspace/pending";

export interface PhotoTarget {
  id: string;
  kind: "portrait" | "board";
  name: string;
}

export async function installClipboardPhoto(target: PhotoTarget) {
  return runWorkspaceTask(async () => {
    const image = await importPhoto({ kind: "clipboard" });
    if (!image) throw new Error("Copy a screenshot or picture and try again.");
    try {
      if (target.kind === "portrait") {
        await commitCrop(
          { image, transform: freshTransform() },
          { id: target.id },
        );
      } else {
        await invoke("install_board_photo", {
          id: target.id,
          token: image.token,
        });
      }
    } finally {
      // A cleanup error must not turn a successful save into a misleading failure.
      await releasePhoto(image.token).catch((error: unknown) => {
        console.error("Unable to release the temporary clipboard photo", error);
      });
    }
  });
}
