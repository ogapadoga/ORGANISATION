import { createContext, useContext } from "react";
import type { PowerContextValue } from "./types";
import type { Portrait } from "../../types/domain";
export const PowerContext = createContext<PowerContextValue | null>(null);
export const usePowerContext = () => useContext(PowerContext);
export function useHasFolderLink(portrait: Portrait) {
  const power = usePowerContext();
  return Boolean(
    portrait.linkedFolderPath || power?.linkedPortraitIds.has(portrait.id),
  );
}
