import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PortraitDialog } from "./PortraitDialog";
import { catalogue } from "../services/catalogue";
import { folders } from "../services/folders";
import { flushWorkspaceTasks } from "../features/workspace/pending";
import { tagsApi } from "../features/tags/service";
import type { Portrait } from "../types/domain";
vi.mock("../features/tags/service", () => ({ tagsApi: { save: vi.fn() } }));

vi.mock("../services/catalogue", () => ({ catalogue: { save: vi.fn() } }));
vi.mock("../services/folders", () => ({ folders: { pick: vi.fn() } }));
vi.mock("../features/thumbnail/ThumbnailAdjuster", () => ({
  ThumbnailAdjuster: () => null,
}));
const props = () => ({
  portrait: null,
  sectionId: "section",
  sections: [],
  onClose: vi.fn(),
  onSaved: vi.fn(async () => undefined),
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(catalogue.save).mockResolvedValue("new-id");
});

it("focuses Name, explains empty collections and labels adding versus changing a photo", () => {
  const { rerender } = render(<PortraitDialog {...props()} />);
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  expect(
    screen.getByRole("button", { name: "Add photo…" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("No collections yet. Type a name to create one"),
  ).toBeInTheDocument();
  rerender(
    <PortraitDialog
      {...props()}
      portrait={{ id: "existing", thumbnailPath: "saved.png" } as Portrait}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Change photo…" }),
  ).toBeInTheDocument();
});

it("preserves newer form edits and waits for a pending tag before saving the portrait", async () => {
  let finish!: (id: string) => void;
  vi.mocked(tagsApi.save).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<PortraitDialog {...props()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "Before" },
  });
  fireEvent.change(
    screen.getByRole("textbox", { name: "Search collections" }),
    {
      target: { value: "Tag" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "+ Create “Tag”" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "After" },
  });
  expect(screen.getByRole("button", { name: "Save portrait" })).toBeDisabled();
  await act(async () => finish("tag"));
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("After");
  fireEvent.click(screen.getByRole("button", { name: "Save portrait" }));
  await waitFor(() =>
    expect(catalogue.save).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: "After", tagIds: ["tag"] }),
      null,
    ),
  );
});

it("retries only refresh after a portrait was committed, avoiding duplicate creates", async () => {
  const callbacks = props();
  callbacks.onSaved.mockRejectedValueOnce(new Error("read unavailable"));
  render(<PortraitDialog {...callbacks} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "Only once" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save portrait" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("alert")).toHaveTextContent(/saved/i);
  fireEvent.click(screen.getByRole("button", { name: "Retry refresh" }));
  await waitFor(() => expect(callbacks.onClose).toHaveBeenCalledOnce());
  expect(catalogue.save).toHaveBeenCalledOnce();
  expect(callbacks.onSaved).toHaveBeenCalledTimes(2);
});

it("preserves edits made while a folder picker is pending and prevents premature save", async () => {
  let finish!: (path: string | null) => void;
  vi.mocked(folders.pick).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<PortraitDialog {...props()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "Before" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Browse folder…" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "After" },
  });
  expect(screen.getByRole("button", { name: "Save portrait" })).toBeDisabled();
  await act(async () => finish("C:\\fixture"));
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("After");
  fireEvent.click(screen.getByRole("button", { name: "Save portrait" }));
  await waitFor(() =>
    expect(catalogue.save).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "After",
        linkedFolderPath: "C:\\fixture",
      }),
      null,
    ),
  );
});

it("accepts a rapid repeated submit once and keeps the close barrier until refresh finishes", async () => {
  let finish!: () => void;
  const callbacks = props();
  callbacks.onSaved.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve(undefined);
    }),
  );
  const { container } = render(<PortraitDialog {...callbacks} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "Once" },
  });
  act(() => {
    fireEvent.submit(container.querySelector("form")!);
    fireEvent.submit(container.querySelector("form")!);
  });
  await waitFor(() => expect(callbacks.onSaved).toHaveBeenCalled());
  const closed = vi.fn();
  const barrier = flushWorkspaceTasks().then(closed);
  await act(async () => {
    await Promise.resolve();
  });
  expect(closed).not.toHaveBeenCalled();
  await act(async () => {
    finish();
    await barrier;
  });
  expect(catalogue.save).toHaveBeenCalledOnce();
});
