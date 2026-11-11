import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { BackupPage } from "./BackupPage";
import { backups, type BackupSummary } from "./service";
vi.mock("./service", () => ({
  backups: {
    list: vi.fn(),
    chooseImport: vi.fn(),
    inspect: vi.fn(),
    restore: vi.fn(),
    create: vi.fn(),
    export: vi.fn(),
    remove: vi.fn(),
  },
}));
const first: BackupSummary = {
  id: "first",
  path: "first.backup",
  fileName: "first.backup",
  createdAt: 100,
  size: 200,
  kind: "manual",
  portraitCount: 3,
  boardCount: 0,
  tagCount: 0,
  feedbackCount: 0,
  linkedFolderCount: 0,
  imageCount: 0,
  missingManagedFiles: 0,
  formatVersion: 1,
  integrity: "verified",
};
const second = {
  ...first,
  id: "second",
  path: "second.backup",
  createdAt: 200,
  portraitCount: 9,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(backups.list).mockResolvedValue([first, second]);
  vi.mocked(backups.inspect).mockImplementation(async (path) =>
    path === first.path ? first : second,
  );
  vi.mocked(backups.create).mockResolvedValue(first);
  vi.mocked(backups.chooseImport).mockResolvedValue(null);
});
function setup(beforeTransfer = vi.fn(async () => {})) {
  const notice = vi.fn();
  render(
    <BackupPage
      settings={{}}
      beforeTransfer={beforeTransfer}
      onNavigate={vi.fn()}
      onChange={vi.fn()}
      onRestored={vi.fn()}
      onNotice={notice}
    />,
  );
  return { notice };
}
it("keeps the first backup review exclusive until its native inspection completes", async () => {
  let finish!: (value: BackupSummary) => void;
  vi.mocked(backups.inspect).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  setup();
  const previews = await screen.findAllByRole("button", {
    name: "Preview / Restore",
  });
  fireEvent.click(previews[0]);
  fireEvent.click(previews[1]);
  expect(backups.inspect).toHaveBeenCalledTimes(1);
  expect(previews[1]).toBeDisabled();
  await act(async () => finish(first));
  expect(
    await screen.findByRole("dialog", { name: "Restore preview" }),
  ).toHaveTextContent("3");
  expect(backups.inspect).toHaveBeenCalledWith(first.path);
});
it("flushes pending work before Create backup, just like workspace export", async () => {
  let finish!: () => void;
  const before = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  setup(before);
  await screen.findAllByRole("button", { name: "Preview / Restore" });
  fireEvent.click(screen.getByRole("button", { name: "+ Create backup" }));
  await act(async () => {});
  expect(before).toHaveBeenCalledOnce();
  expect(backups.create).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(backups.create).toHaveBeenCalledOnce());
});
it("reports export errors and unlocks actions for a retry", async () => {
  vi.mocked(backups.export)
    .mockRejectedValueOnce(new Error("Destination unavailable"))
    .mockResolvedValue(true);
  const { notice } = setup();
  const buttons = await screen.findAllByRole("button", { name: "Export…" });
  fireEvent.click(buttons[0]);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Destination unavailable",
  );
  expect(buttons[0]).toBeEnabled();
  fireEvent.click(buttons[0]);
  await waitFor(() => expect(notice).toHaveBeenCalledWith("Backup exported."));
});
it("keeps Open backup busy through picker cancellation and permits retry", async () => {
  let cancel!: (value: null) => void;
  vi.mocked(backups.chooseImport).mockReturnValueOnce(
    new Promise((resolve) => {
      cancel = resolve;
    }),
  );
  setup();
  await screen.findAllByRole("button", { name: "Preview / Restore" });
  const button = screen.getByRole("button", { name: "Open backup…" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(backups.chooseImport).toHaveBeenCalledOnce();
  expect(button).toBeDisabled();
  await act(async () => cancel(null));
  expect(button).toBeEnabled();
  expect(backups.inspect).not.toHaveBeenCalled();
  vi.mocked(backups.chooseImport).mockResolvedValueOnce(second.path);
  fireEvent.click(button);
  await screen.findByRole("dialog", { name: "Restore preview" });
  expect(backups.inspect).toHaveBeenCalledWith(second.path);
});
