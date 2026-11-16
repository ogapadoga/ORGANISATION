import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BackupPage } from "./BackupPage";
import { backups, type BackupSummary } from "./service";
vi.mock("./service", () => ({
  backups: {
    list: vi.fn(async () => []),
    chooseImport: vi.fn(async () => "transfer.organisation-backup"),
    inspect: vi.fn(),
    restore: vi.fn(),
    create: vi.fn(),
    export: vi.fn(async () => true),
  },
}));
const summary: BackupSummary = {
  id: "backup",
  path: "transfer.organisation-backup",
  fileName: "transfer.organisation-backup",
  createdAt: 100,
  size: 200,
  kind: "manual",
  portraitCount: 3,
  boardCount: 0,
  tagCount: 0,
  feedbackCount: 0,
  linkedFolderCount: 1,
  imageCount: 3,
  missingManagedFiles: 0,
  formatVersion: 1,
  integrity: "verified",
};
const baseProps = () => ({
  settings: {},
  onNavigate: vi.fn(),
  onChange: vi.fn(),
  onRestored: vi.fn(),
  onNotice: vi.fn(),
});
it("prevents a second backup preview from replacing the pending restore target", async () => {
  const other = {
    ...summary,
    id: "other",
    path: "other.organisation-backup",
    portraitCount: 9,
  };
  vi.mocked(backups.list).mockResolvedValueOnce([summary, other]);
  let finish!: (value: BackupSummary) => void;
  vi.mocked(backups.inspect).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<BackupPage {...baseProps()} />);
  const previews = await screen.findAllByRole("button", {
    name: "Preview / Restore",
  });
  fireEvent.click(previews[0]);
  expect(previews[1]).toBeDisabled();
  expect(screen.getAllByRole("button", { name: "Export…" })[0]).toBeDisabled();
  await act(async () => finish(summary));
  expect(
    screen.getByRole("dialog", { name: "Restore preview" }),
  ).toHaveTextContent("3");
});
it("locks actions while choosing a backup and unlocks when the chooser is cancelled", async () => {
  let cancel!: (path: null) => void;
  vi.mocked(backups.chooseImport).mockReturnValueOnce(
    new Promise((resolve) => {
      cancel = resolve;
    }),
  );
  render(<BackupPage {...baseProps()} />);
  await screen.findByText("No backups yet");
  fireEvent.click(screen.getByRole("button", { name: "Open backup…" }));
  expect(
    screen.getByRole("button", { name: "+ Create backup" }),
  ).toBeDisabled();
  await act(async () => cancel(null));
  expect(screen.getByRole("button", { name: "+ Create backup" })).toBeEnabled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("shows export failures and allows another attempt", async () => {
  vi.mocked(backups.list).mockResolvedValueOnce([summary]);
  vi.mocked(backups.export).mockRejectedValueOnce(
    new Error("Destination is unavailable"),
  );
  render(<BackupPage {...baseProps()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Export…" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Destination is unavailable",
  );
  expect(screen.getByRole("button", { name: "Export…" })).toBeEnabled();
});
it("previews targeted arrangement import and waits for acknowledgement before applying", async () => {
  vi.mocked(backups.inspect).mockResolvedValue(summary);
  vi.mocked(backups.restore).mockResolvedValue({
    mode: "roster",
    safetyBackup: summary,
    portraitsAdded: 1,
    portraitsUpdated: 2,
    portraitsSkipped: 0,
    boardsAdded: 0,
    feedbackAdded: 0,
  });
  const before = vi.fn(async () => undefined),
    reload = vi.fn(async () => undefined);
  render(
    <BackupPage
      laptop
      settings={{}}
      onNavigate={vi.fn()}
      onChange={vi.fn()}
      onRestored={reload}
      onNotice={vi.fn()}
      beforeTransfer={before}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Import three-column arrangement…" }),
  );
  const apply = await screen.findByRole("button", {
    name: "Import arrangement",
  });
  expect(apply).toBeDisabled();
  expect(
    screen.queryByRole("radio", { name: /Replace this catalogue/ }),
  ).not.toBeInTheDocument();
  expect(backups.restore).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: /safety backup/ }));
  fireEvent.click(apply);
  await waitFor(() =>
    expect(backups.restore).toHaveBeenCalledWith(summary.path, "roster"),
  );
  expect(before).toHaveBeenCalledOnce();
  await screen.findByText(
    /Imported 1 new portraits and updated 2 matching portraits/,
  );
  expect(reload).toHaveBeenCalledOnce();
});
it("exports a verified workspace only after flushing pending settings", async () => {
  vi.mocked(backups.create).mockResolvedValue(summary);
  const calls: string[] = [];
  vi.mocked(backups.create).mockImplementationOnce(async () => {
    calls.push("create");
    return summary;
  });
  const notice = vi.fn();
  render(
    <BackupPage
      settings={{}}
      onNavigate={vi.fn()}
      onChange={vi.fn()}
      onRestored={vi.fn()}
      onNotice={notice}
      beforeTransfer={async () => {
        calls.push("flush");
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Export workspace…" }));
  await waitFor(() => expect(backups.export).toHaveBeenCalledWith(summary));
  expect(calls).toEqual(["flush", "create"]);
  await waitFor(() =>
    expect(notice).toHaveBeenCalledWith(
      expect.stringContaining("Workspace exported"),
    ),
  );
});

it("puts transfer details in a disclosure and retains backup actions", async () => {
  render(<BackupPage {...baseProps()} />);
  await screen.findByRole("heading", { name: "Backups & recovery" });
  expect(
    screen.getByRole("heading", {
      name: "Move your catalogue to another computer",
    }),
  ).toBeInTheDocument();
  const summary = screen.getByText("How it works");
  expect(summary.closest("details")).not.toHaveAttribute("open");
  expect(
    screen.getByRole("button", { name: "+ Create backup" }),
  ).toBeInTheDocument();
  expect(
    screen
      .getByLabelText("Automatic backup schedule")
      .closest(".backup-schedule-controls"),
  ).toContainElement(screen.getByLabelText("Automatic backups to keep"));
});
