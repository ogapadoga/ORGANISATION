import { invoke } from "@tauri-apps/api/core";
export interface NameTarget {
  id: string;
  kind: "portrait" | "board";
  name: string;
}
export function renameCard(target: NameTarget, name: string) {
  return invoke<string>("rename_card", {
    id: target.id,
    kind: target.kind,
    previous: target.name,
    name,
  });
}
export function nameError(target: NameTarget, value: string) {
  const limit = target.kind === "portrait" ? 300 : 90;
  return !value.trim() ||
    [...value.trim()].length > limit ||
    /[\r\n\t]/.test(value)
    ? `Enter a ${target.kind === "portrait" ? "name" : "title"} of 1–${limit} characters on one line.`
    : "";
}
