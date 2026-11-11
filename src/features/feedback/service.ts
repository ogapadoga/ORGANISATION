import { invoke } from "@tauri-apps/api/core";
export const categories = [
  { id: "ideas", name: "Ideas", colour: "#f8e7ee" },
  { id: "problems", name: "Problems", colour: "#f8e5df" },
  { id: "design", name: "Design", colour: "#ede7f5" },
  { id: "workflow", name: "Workflow", colour: "#e3eef5" },
  { id: "next-release", name: "Next Release", colour: "#e8eedf" },
] as const;
export type Category = (typeof categories)[number]["id"];
export const statuses = [
  "open",
  "considering",
  "planned",
  "in-progress",
  "done",
] as const;
export const priorities = ["Low", "Normal", "High", "Urgent"];
export interface FeedbackNote {
  id: string;
  title: string;
  body: string;
  category: Category;
  priority: number;
  status: (typeof statuses)[number];
  archived: boolean;
  sortOrder: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export type FeedbackInput = Omit<
  FeedbackNote,
  "id" | "sortOrder" | "createdAt" | "updatedAt"
> & { id: string | null };
export const feedback = {
  load: () => invoke<FeedbackNote[]>("load_feedback"),
  save: (input: FeedbackInput) =>
    invoke<FeedbackNote>("save_feedback", { input }),
  remove: (note: FeedbackNote) =>
    invoke<void>("delete_feedback", { id: note.id, revision: note.revision }),
  move: (id: string, before: string) =>
    invoke<void>("move_feedback", { id, before }),
};
