import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { EditableName } from "./EditableName";
import { NameEditingContext, useNameEditing } from "./useNameEditing";
import { renameCard } from "./service";
vi.mock("./service", async (original) => ({
  ...(await original<typeof import("./service")>()),
  renameCard: vi.fn(async (_target, value: string) => value),
}));
const saved = vi.fn(async () => {}),
  notice = vi.fn(),
  opened = vi.fn();
function Harness() {
  const [enabled, setEnabled] = useState(true);
  const [show, setShow] = useState(true);
  const mode = useNameEditing(
    true,
    enabled,
    () => setEnabled((on) => !on),
    saved,
    notice,
  );
  return (
    <NameEditingContext.Provider value={mode}>
      <button onClick={mode.toggle}>Toggle</button>
      <button onClick={() => setShow(false)}>Hide first</button>
      <input aria-label="Search" />
      {show && (
        <article onDoubleClick={opened} onKeyDown={opened}>
          <EditableName
            target={{ id: "a", kind: "portrait", name: "Amelia Hart" }}
          >
            Amelia Hart
          </EditableName>
        </article>
      )}
      <EditableName target={{ id: "b", kind: "portrait", name: "Clara Grey" }}>
        Clara Grey
      </EditableName>
    </NameEditingContext.Provider>
  );
}
function hover(name = "Amelia Hart") {
  fireEvent.pointerEnter(screen.getByText(name));
}
const field = () =>
  screen.getByRole("textbox", { name: "Edit name for Amelia Hart" });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(renameCard).mockImplementation(async (_target, value) => value);
});
it("hover focuses and selects the name so typing immediately replaces it", async () => {
  render(<Harness />);
  hover();
  expect(field()).toHaveFocus();
  expect(field()).toHaveValue("Amelia Hart");
  const input = field() as HTMLInputElement;
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 11]);
  fireEvent.change(input, { target: { value: "Amélie 林" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(renameCard).toHaveBeenCalledExactlyOnceWith(
    { id: "a", kind: "portrait", name: "Amelia Hart" },
    "Amélie 林",
  );
  expect(opened).not.toHaveBeenCalled();
});
it("locks a changed name to its original card when the pointer moves", async () => {
  render(<Harness />);
  hover();
  fireEvent.change(field(), { target: { value: "New name" } });
  hover("Clara Grey");
  expect(field()).toHaveFocus();
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(renameCard).not.toHaveBeenCalled();
  expect(screen.getByText("Amelia Hart")).toBeVisible();
  hover("Clara Grey");
  expect(
    screen.getByRole("textbox", { name: "Edit name for Clara Grey" }),
  ).toHaveFocus();
});
it("blank and overlong names retain the draft on Enter; errors can be retried", async () => {
  render(<Harness />);
  hover();
  for (const value of ["   ", "x".repeat(301)]) {
    fireEvent.change(field(), { target: { value } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(field()).toHaveAttribute("aria-invalid", "true");
  }
  expect(renameCard).not.toHaveBeenCalled();
  vi.mocked(renameCard).mockRejectedValueOnce(new Error("Database busy"));
  fireEvent.change(field(), { target: { value: "Retry this" } });
  fireEvent.keyDown(field(), { key: "Enter" });
  await waitFor(() => expect(field()).toHaveAttribute("aria-invalid", "true"));
  expect(field()).toHaveValue("Retry this");
  fireEvent.keyDown(field(), { key: "Enter" });
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
});
it("saves on blur or virtualization unmount but never writes a hover-only name", async () => {
  render(<Harness />);
  hover();
  fireEvent.blur(field());
  expect(renameCard).not.toHaveBeenCalled();
  hover();
  fireEvent.change(field(), { target: { value: "Saved on blur" } });
  fireEvent.blur(field());
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  hover();
  fireEvent.change(field(), { target: { value: "Saved on scroll" } });
  fireEvent.click(screen.getByText("Hide first"));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(renameCard).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: "a" }),
    "Saved on scroll",
  );
});
it("does not steal focus from search, ignores IME confirmation, and switches off safely", async () => {
  render(<Harness />);
  screen.getByRole("textbox", { name: "Search" }).focus();
  hover();
  expect(
    screen.queryByRole("textbox", { name: /Edit name/ }),
  ).not.toBeInTheDocument();
  screen.getByRole("textbox", { name: "Search" }).blur();
  hover();
  fireEvent.change(field(), { target: { value: "林" } });
  fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
  expect(renameCard).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Toggle"));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
});
