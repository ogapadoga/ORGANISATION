import { useEffect, useState } from "react";
import { reportError } from "../../state/notifications";

export const MAX_FONT_BYTES = 5 * 1024 * 1024;
export type PortraitFont = { name: string; data: string };
export function portraitFont(value: unknown): PortraitFont | null {
  if (!value || typeof value !== "object") return null;
  const font = value as PortraitFont;
  return typeof font.name === "string" &&
    /\.(ttf|otf)$/i.test(font.name) &&
    typeof font.data === "string" &&
    font.data.length <= Math.ceil(MAX_FONT_BYTES / 3) * 4
    ? font
    : null;
}
export function fontBytes(data: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}
export async function readPortraitFont(file: File): Promise<PortraitFont> {
  if (!/\.(ttf|otf)$/i.test(file.name))
    throw new Error("Choose a TTF or OTF font.");
  if (file.size > MAX_FONT_BYTES)
    throw new Error("Choose a font smaller than 5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (
    bytes.length < 12 ||
    !["00010000", "4f54544f", "74727565"].includes(
      Array.from(bytes.slice(0, 4), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    )
  )
    throw new Error("This file is not a valid TTF or OTF font.");
  try {
    await new FontFace("PortraitFontValidation", bytes).load();
  } catch {
    throw new Error(
      "This font could not be loaded. Choose another TTF or OTF file.",
    );
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { name: file.name, data: btoa(binary) };
}
export function usePortraitFont(value: unknown) {
  const font = portraitFont(value);
  const data = font?.data;
  const [loaded, setLoaded] = useState<string>();
  useEffect(() => {
    if (!data) return;
    let active = true;
    let face: FontFace | undefined;
    async function load() {
      try {
        face = new FontFace("PortraitCustom", fontBytes(data!));
        await face.load();
        if (active) {
          document.fonts.add(face);
          setLoaded(data);
        }
      } catch {
        if (active)
          reportError(
            "The saved portrait font could not be loaded. Upload it again in Appearance.",
          );
      }
    }
    void load();
    return () => {
      active = false;
      if (face) document.fonts.delete(face);
    };
  }, [data]);
  return data && loaded === data ? '"PortraitCustom"' : undefined;
}
