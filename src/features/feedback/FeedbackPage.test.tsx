import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FeedbackPage } from "./FeedbackPage";
import { feedback, type FeedbackNote } from "./service";
vi.mock("./service", async (original) => ({
  ...(await original<typeof import("./service")>()),
  feedback: { load: vi.fn(async () => []), save: vi.fn() },
}));
it("shows one empty state and opens the editor only after creating a note", async () => {
  const note: FeedbackNote = {
    id: "note",
    title: "New note",
    body: "",
    category: "ideas",
    priority: 1,
    status: "open",
    archived: false,
    sortOrder: 0,
    revision: 0,
    createdAt: "2026-11-16",
    updatedAt: "2026-11-16",
  };
  vi.mocked(feedback.save).mockResolvedValue(note);
  vi.mocked(feedback.load).mockResolvedValueOnce([]).mockResolvedValue([note]);
  render(<FeedbackPage />);
  await screen.findByText("Room for your next idea");
  expect(
    screen.queryByRole("region", { name: "Feedback note editor" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText("Your development notebook"),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /New note/ }));
  expect(
    await screen.findByRole("region", { name: "Feedback note editor" }),
  ).toBeInTheDocument();
});
