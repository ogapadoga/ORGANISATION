import { open } from "@tauri-apps/plugin-dialog";
import { PHOTO_FILTER } from "./photoFormats";
export const pickThumbnail = () =>
  open({
    multiple: false,
    directory: false,
    title: "Choose a portrait image",
    filters: [PHOTO_FILTER],
  });
