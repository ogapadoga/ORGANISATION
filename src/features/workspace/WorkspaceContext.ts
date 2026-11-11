import { createContext } from "react";
import type { ToolsAction, WorkspaceSnapshot } from "./types";
import type { Portrait } from "../../types/domain";
export interface WorkspaceController {
  data: WorkspaceSnapshot;
  busy: boolean;
  run: (action: ToolsAction) => Promise<boolean>;
  matches?: (p: Portrait) => boolean;
  openTools?: (tab: import("./types").ToolTab) => void;
}
export const WorkspaceContext = createContext<WorkspaceController | null>(null);
