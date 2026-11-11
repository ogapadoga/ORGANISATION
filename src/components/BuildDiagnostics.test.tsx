import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { BuildDiagnostics } from "./BuildDiagnostics";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  isTauri: () => true,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(save).mockReset();
  vi.mocked(invoke).mockResolvedValue({
    buildId: "fixture-build",
    sourceFingerprint: "a".repeat(64),
    profile: "debug",
  });
});
it("displays the native identity and explicitly saves a technical report", async () => {
  vi.mocked(save).mockResolvedValue("C:\\fixture\\new.json");
  render(<BuildDiagnostics />);
  fireEvent.click(await screen.findByText("Build and diagnostics"));
  expect(await screen.findByText("fixture-build")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Save diagnostics" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Diagnostics saved.",
  );
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      filters: [{ name: "JSON diagnostics", extensions: ["json"] }],
    }),
  );
  expect(invoke).toHaveBeenCalledWith("save_diagnostics", {
    path: "C:\\fixture\\new.json",
  });
});
it("cancellation never invokes export", async () => {
  vi.mocked(save).mockResolvedValue(null);
  render(<BuildDiagnostics />);
  fireEvent.click(await screen.findByText("Build and diagnostics"));
  fireEvent.click(screen.getByRole("button", { name: "Save diagnostics" }));
  expect(await screen.findByRole("status")).toHaveTextContent("cancelled");
  expect(invoke).not.toHaveBeenCalledWith(
    "save_diagnostics",
    expect.anything(),
  );
});
it("reports failures clearly without displaying unfiltered exceptions and permits retry", async () => {
  vi.mocked(save).mockRejectedValue(new Error("PRIVATE C:\\Users\\secret"));
  render(<BuildDiagnostics />);
  fireEvent.click(await screen.findByText("Build and diagnostics"));
  fireEvent.click(screen.getByRole("button", { name: "Save diagnostics" }));
  expect(await screen.findByRole("status")).toHaveTextContent("not saved");
  expect(screen.queryByText(/PRIVATE/)).not.toBeInTheDocument();
  vi.mocked(save).mockResolvedValue("C:\\fixture\\new.json");
  vi.mocked(invoke).mockRejectedValueOnce(new Error("PRIVATE storage error"));
  fireEvent.click(screen.getByRole("button", { name: "Save diagnostics" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("save_diagnostics", expect.anything()),
  );
  expect(screen.getByRole("status")).toHaveTextContent("not saved");
});

it("keeps the laptop workflow free of added diagnostic controls", async () => {
  vi.mocked(invoke).mockResolvedValue({ edition: "laptop", buildId: "laptop" });
  render(<BuildDiagnostics />);
  await waitFor(() =>
    expect(screen.queryByText("Build and diagnostics")).not.toBeInTheDocument(),
  );
});
