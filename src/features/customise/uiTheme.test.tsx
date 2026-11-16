import { act, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { interfaceTheme, uiTheme, useUiTheme } from "./uiTheme";
import { sectionStyle } from "./appearance";
import { CustomisePage } from "./CustomisePage";

afterEach(() => {
  delete document.documentElement.dataset.uiTheme;
});
it("falls back to light for absent or invalid stored preferences", () => {
  for (const value of [undefined, null, true, "system", "DARK", {}]) {
    expect(uiTheme(value)).toBe("light");
  }
  expect(uiTheme("dark")).toBe("dark");
});
it("starts the minimal interface in light and respects subsequent explicit choices", () => {
  expect(interfaceTheme({ ui_theme: "dark" })).toBe("light");
  expect(interfaceTheme({ ui_theme: "dark", ui_palette: "minimal" })).toBe(
    "dark",
  );
  expect(interfaceTheme({ ui_theme: "light", ui_palette: "minimal" })).toBe(
    "light",
  );
});
it("updates document theme immediately and cleans up on unmount", async () => {
  const error = vi.fn();
  function Theme({ value }: { value: "light" | "dark" }) {
    useUiTheme(value, error);
    return null;
  }
  const view = render(<Theme value="light" />);
  expect(document.documentElement.dataset.uiTheme).toBe("light");
  await act(async () => view.rerender(<Theme value="dark" />));
  expect(document.documentElement.dataset.uiTheme).toBe("dark");
  expect(error).not.toHaveBeenCalled();
  view.unmount();
  expect(document.documentElement.dataset.uiTheme).toBeUndefined();
});
it("keeps saved section surfaces and ink identical across interface themes", () => {
  for (const colour of ["#FAD7CE", "#CBE8D8", "#112233"]) {
    document.documentElement.dataset.uiTheme = "light";
    const light = sectionStyle(colour, true);
    document.documentElement.dataset.uiTheme = "dark";
    expect(sectionStyle(colour, true)).toEqual(light);
    expect(light.background).toBe(colour);
    expect(light).toMatchObject({ "--section-colour": colour });
  }
});
it("Customise exposes accessible light/dark choices and only writes the theme preference", () => {
  const change = vi.fn();
  render(
    <CustomisePage
      sections={[]}
      settings={{ ui_theme: "dark", ui_palette: "minimal" }}
      boardsName="Boards"
      onNavigate={vi.fn()}
      onSettings={vi.fn()}
      onChange={change}
      onFlush={vi.fn()}
    />,
  );
  expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "Light" }));
  expect(change).toHaveBeenCalledWith({
    ui_theme: "light",
    ui_palette: "minimal",
  });
});
