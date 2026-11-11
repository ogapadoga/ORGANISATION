import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ProfileFields } from "./ProfileFields";
import { WorkspaceContext, type WorkspaceController } from "./WorkspaceContext";
import { emptyWorkspace } from "./types";

it("retains edits typed while the previous profile save is in flight", async () => {
  let finish!: (saved: boolean) => void;
  const run = vi
    .fn<WorkspaceController["run"]>()
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValue(true);
  let data = {
    ...emptyWorkspace,
    fields: [{ id: "bio", name: "Biography", kind: "text" as const }],
    values: { person: { bio: "Original" } },
  };
  const view = (busy: boolean) => (
    <WorkspaceContext.Provider value={{ data, busy, run }}>
      <ProfileFields id="person" />
    </WorkspaceContext.Provider>
  );
  const { rerender } = render(view(false));
  const input = screen.getByRole("textbox", { name: "Biography" });
  fireEvent.change(input, { target: { value: "First save" } });
  fireEvent.click(screen.getByRole("button", { name: "Save profile details" }));
  rerender(view(true));
  fireEvent.change(input, { target: { value: "Newer unsaved edit" } });
  data = { ...data, values: { person: { bio: "First save" } } };
  rerender(view(true));
  await act(async () => finish(true));
  rerender(view(false));
  expect(input).toHaveValue("Newer unsaved edit");
  expect(
    screen.getByRole("button", { name: "Save profile details" }),
  ).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Save profile details" }));
  expect(run).toHaveBeenLastCalledWith({
    kind: "saveFields",
    portraitId: "person",
    values: { bio: "Newer unsaved edit" },
  });
});
