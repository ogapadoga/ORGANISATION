import { invoke } from "@tauri-apps/api/core";
import type { Portrait } from "../types/domain";
import type { PortraitInput } from "./catalogue";
export interface Board extends Portrait {
  displayTitle: string;
}
export const boards = {
  load: () => invoke<Board[]>("load_boards"),
  save: (
    input: PortraitInput,
    thumbnailSource: string | null = null,
    displayTitle?: string,
  ) => invoke<string>("save_board", { input, thumbnailSource, displayTitle }),
  delete: (id: string) => invoke<void>("delete_board", { id }),
  move: (id: string, beforeId: string | null) =>
    invoke<void>("move_board", { id, beforeId }),
};
