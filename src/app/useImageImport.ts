import type { Severity } from "../state/notifications";
import { userMessage } from "../services/errors";
import { useCallback, useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Snapshot } from "../services/catalogue";
import type { Portrait } from "../types/domain";
import type { ImageSource } from "../features/jpg-import/ImageImportDialog";

interface ImportRequest {
  sources: ImageSource[];
  sectionId: string;
  portrait?: Portrait;
}

interface ImageImportOptions {
  catalogue: Snapshot | null;
  focus: string | null;
  notify: (message: string, severity?: Severity) => void;
}

/** Both native selection and canvas drops lead to the same reviewed import. */
export function useImageImport({
  catalogue,
  focus,
  notify,
}: ImageImportOptions) {
  const [request, updateRequest] = useState<ImportRequest | null>(null);
  const reserved = useRef(false);
  const currentRequest = useRef<ImportRequest | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const setRequest = useCallback((next: ImportRequest | null) => {
    currentRequest.current = next;
    reserved.current = next !== null;
    updateRequest(next);
  }, []);
  function available() {
    if (!reserved.current) return true;
    notify("Finish or close the current image import before starting another.");
    return false;
  }

  async function pick(sectionId: string, portrait?: Portrait) {
    if (!available()) return;
    reserved.current = true;
    try {
      const chosen = await open({
        title: portrait ? "Replace portrait photo" : "Import portrait images",
        directory: false,
        multiple: !portrait,
        filters: [
          {
            name: "JPG, PNG and WebP photos",
            extensions: ["jpg", "jpeg", "png", "webp"],
          },
        ],
      });
      if (!chosen || !mounted.current) return;
      const sources = Array.isArray(chosen) ? chosen : [chosen];
      if (sources.length) setRequest({ sources, sectionId, portrait });
    } catch (error) {
      if (mounted.current) notify(userMessage(error), "error");
    } finally {
      if (!currentRequest.current) reserved.current = false;
    }
  }

  function drop(files: FileList, target: EventTarget | null) {
    const sources = Array.from(files);
    if (!sources.length || !catalogue || !available()) return;
    const element = target instanceof Element ? target : null;
    const portraitId =
      element?.closest<HTMLElement>("[data-portrait-id]")?.dataset.portraitId;
    const portrait = catalogue.portraits.find(
      (person) => person.id === portraitId,
    );
    const sectionId =
      element?.closest<HTMLElement>("[data-section-id]")?.dataset.sectionId ??
      focus ??
      catalogue.sections[0]?.id;
    if (!sectionId) return;
    if (portrait && sources.length > 1 && catalogue.edition === "laptop") {
      notify(
        "Drop one photo onto a portrait to replace it, or drop several into a column to create portraits.",
      );
      return;
    }
    setRequest({ sources, sectionId, portrait });
  }

  return { request, setRequest, pick, drop };
}
