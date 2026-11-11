import { open } from "@tauri-apps/plugin-dialog";
export const pickThumbnail = () =>
  open({
    multiple: false,
    directory: false,
    title: "Choose a portrait image",
    filters: [
      { name: "Portrait images", extensions: ["jpg", "jpeg", "png", "webp"] },
    ],
  });
