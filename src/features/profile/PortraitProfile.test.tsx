import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PortraitProfile } from "./PortraitProfile";
import { installClipboardPhoto } from "../photo-installation/service";
import type { Portrait } from "../../types/domain";
import { PowerContext } from "../power/PowerContext";
import { emptyPower, type PowerContextValue } from "../power/types";

vi.mock("../photo-installation/service", () => ({
  installClipboardPhoto: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
}));

const portrait: Portrait = {
  id: "person-a",
  sectionId: "blush",
  displayName: "Unnamed 001",
  thumbnailPath: "old.png",
  linkedFolderPath: "D:\\My folder",
  notes: "Keep these notes",
  sortOrder: 3,
  lastFolderStatus: "available",
  lastOpenedAt: null,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  tagIds: [],
};
const saved = vi.fn<() => Promise<unknown>>();
const close = vi.fn();
const tag = vi.fn();
function profile(person = portrait) {
  return (
    <PortraitProfile
      portrait={person}
      sections={[]}
      tags={[]}
      presets={[]}
      availableTags={[]}
      onSaved={saved}
      onClose={close}
      onTag={tag}
    />
  );
}
const dialog = () => screen.getByRole("dialog", { name: "Portrait profile" });
const pasteButton = () => screen.getByRole("button", { name: "Paste photo" });

it("groups the profile, saves each rating decision and numeric rating, and has one close control", async () => {
  const run = vi.fn(async () => true);
  const value: PowerContextValue = {
    data: emptyPower,
    people: [portrait],
    linkedPortraitIds: new Set(),
    busy: false,
    error: "",
    run,
    refresh: vi.fn(),
    task: async (action) => action(),
  };
  const { rerender } = render(
    <PowerContext.Provider value={value}>{profile()}</PowerContext.Provider>,
  );
  for (const name of [
    "Rating",
    "Photo album",
    "Folder links",
    "Profile collections",
  ])
    expect(screen.getByRole("region", { name })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Undecided" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const name of ["Pick", "Reject", "Undecided"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() =>
      expect(run).toHaveBeenLastCalledWith({
        kind: "review",
        portraitId: portrait.id,
        projectId: null,
        rating: 0,
        decision: name.toLowerCase(),
        notes: "",
      }),
    );
  }
  fireEvent.change(screen.getByRole("combobox", { name: "Portrait rating" }), {
    target: { value: "4" },
  });
  await waitFor(() =>
    expect(run).toHaveBeenLastCalledWith(
      expect.objectContaining({ rating: 4, decision: "undecided" }),
    ),
  );
  expect(screen.queryByText("Catalogue rating")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Close profile" }),
  ).not.toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Close dialog" })).toHaveLength(
    1,
  );
  rerender(
    <PowerContext.Provider value={{ ...value, busy: true }}>
      {profile()}
    </PowerContext.Provider>,
  );
  expect(screen.getByRole("button", { name: "Pick" })).toBeDisabled();
  expect(
    screen.getByRole("combobox", { name: "Portrait rating" }),
  ).toBeDisabled();
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(installClipboardPhoto).mockResolvedValue(undefined);
  saved.mockResolvedValue(undefined);
});

it("pastes from the profile shortcut, refreshes the photo, and keeps the profile open", async () => {
  const view = render(profile());
  fireEvent.keyDown(screen.getByRole("button", { name: "Close dialog" }), {
    key: "v",
    ctrlKey: true,
  });
  await screen.findByText("Photo saved.");
  expect(installClipboardPhoto).toHaveBeenCalledExactlyOnceWith({
    id: portrait.id,
    kind: "portrait",
    name: portrait.displayName,
  });
  expect(saved).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
  view.rerender(profile({ ...portrait, thumbnailPath: "replacement.png" }));
  expect(
    screen.getByAltText(`Portrait of ${portrait.displayName}`),
  ).toHaveAttribute("src", "asset://replacement.png");
  expect(
    screen.getByRole("heading", { name: portrait.displayName }),
  ).toBeVisible();
});

it("handles the Paste photo button and native paste event, rejecting duplicate and repeated requests", async () => {
  let finish!: () => void;
  vi.mocked(installClipboardPhoto).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(profile());
  fireEvent.click(pasteButton());
  expect(screen.getByRole("region", { name: "Profile photo" })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  expect(screen.getByRole("button", { name: "Saving photo…" })).toBeDisabled();
  fireEvent.keyDown(dialog(), { key: "v", ctrlKey: true });
  fireEvent.keyDown(dialog(), { key: "v", ctrlKey: true, repeat: true });
  fireEvent.paste(dialog());
  expect(installClipboardPhoto).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await screen.findByText("Photo saved.");
  fireEvent.paste(screen.getByRole("region", { name: "Profile photo" }));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(pasteButton()).toBeEnabled();
});

it("keeps the current photo on clipboard failure and allows retry, including an empty photo", async () => {
  vi.mocked(installClipboardPhoto).mockRejectedValueOnce(
    new Error("No clipboard image"),
  );
  const view = render(profile());
  fireEvent.click(pasteButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Photo not changed. Copy a picture or screenshot and try again.",
  );
  expect(
    screen.getByAltText(`Portrait of ${portrait.displayName}`),
  ).toHaveAttribute("src", "asset://old.png");
  expect(saved).not.toHaveBeenCalled();
  view.rerender(profile({ ...portrait, thumbnailPath: null }));
  expect(
    screen.getByLabelText(`No photo for ${portrait.displayName}`),
  ).toBeVisible();
  fireEvent.click(pasteButton());
  await screen.findByText("Photo saved.");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(saved).toHaveBeenCalledOnce();
});

it("reports a completed save separately when refreshing the catalogue fails", async () => {
  saved.mockRejectedValueOnce(new Error("Refresh unavailable"));
  render(profile());
  fireEvent.click(pasteButton());
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Photo saved. Close and reopen the profile to refresh it.",
  );
  expect(screen.getByRole("alert")).not.toHaveTextContent("Photo not changed");
  expect(pasteButton()).toBeEnabled();
});

it("does not intercept text pastes in tag management and restores profile pasting after returning", async () => {
  render(profile());
  fireEvent.click(screen.getByRole("button", { name: "+ Add Collections" }));
  const input = screen.getByRole("textbox", { name: "Search collections" });
  const shortcut = new KeyboardEvent("keydown", {
    key: "v",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  input.dispatchEvent(shortcut);
  input.dispatchEvent(paste);
  expect(shortcut.defaultPrevented).toBe(false);
  expect(paste.defaultPrevented).toBe(false);
  expect(installClipboardPhoto).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
  fireEvent.keyDown(dialog(), { key: "v", ctrlKey: true });
  await screen.findByText("Photo saved.");
  expect(installClipboardPhoto).toHaveBeenCalledOnce();
});

it("finishes refreshing a save after closing and removes the old dialog's paste listeners", async () => {
  let finish!: () => void;
  vi.mocked(installClipboardPhoto).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(profile());
  const oldDialog = dialog();
  fireEvent.click(pasteButton());
  view.unmount();
  await act(async () => finish());
  expect(saved).toHaveBeenCalledOnce();
  fireEvent.keyDown(oldDialog, { key: "v", ctrlKey: true });
  fireEvent.paste(oldDialog);
  expect(installClipboardPhoto).toHaveBeenCalledTimes(1);
});

it("reads portrait notes and returns to the profile when an edit is cancelled", () => {
  render(profile());
  expect(screen.getByText(portrait.notes)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
  const field = screen.getByRole("textbox", { name: "Notes" });
  expect(field).toHaveValue(portrait.notes);
  fireEvent.change(field, { target: { value: "Discard this change" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByText(portrait.notes)).toBeVisible();
  expect(saved).not.toHaveBeenCalled();
});
