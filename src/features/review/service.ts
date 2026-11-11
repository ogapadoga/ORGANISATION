import { invoke } from "@tauri-apps/api/core";
// Reuse the native ID-based, app-owned image resolver. No caller-supplied paths.
export async function reviewSource(id: string): Promise<string | null> {
  const sources = await invoke<{ id: string; path: string | null }[]>(
    "contact_sheet_sources",
    { ids: [id], originals: true },
  );
  return sources.find((source) => source.id === id)?.path ?? null;
}
