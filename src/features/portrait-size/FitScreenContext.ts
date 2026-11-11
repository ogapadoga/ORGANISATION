import { createContext } from "react";

/** Shared catalogue view action for every app context menu, including dialogs. */
export const FitScreenContext = createContext<(() => void) | null>(null);
