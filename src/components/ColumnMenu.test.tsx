import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnMenu } from "./ColumnMenu";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("measures the panel, flips at edges, follows resize and scroll, and cleans up", () => {
  vi.stubGlobal("innerWidth", 1520);
  vi.stubGlobal("innerHeight", 940);
  let anchor = new DOMRect(1400, 700, 32, 32);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return this.tagName === "BUTTON" ? anchor : new DOMRect(0, 0, 260, 300);
    },
  );
  const view = render(
    <ColumnMenu name="Cream">
      <button>Action</button>
    </ColumnMenu>,
  );
  const menu = screen.getByLabelText("Column options for Cream");
  menu.style.setProperty("--spacing-2", "8px");
  fireEvent(
    menu,
    Object.assign(new Event("toggle"), {
      newState: "open",
      oldState: "closed",
    }),
  );
  expect(menu).toHaveStyle({ left: "1172px", top: "392px" });
  vi.stubGlobal("innerWidth", 1180);
  vi.stubGlobal("innerHeight", 720);
  fireEvent(window, new Event("resize"));
  expect(menu).toHaveStyle({ left: "912px", top: "392px" });
  anchor = new DOMRect(600, 100, 32, 32);
  fireEvent(document, new Event("scroll"));
  expect(menu).toHaveStyle({ left: "372px", top: "140px" });
  fireEvent(
    menu,
    Object.assign(new Event("toggle"), {
      newState: "closed",
      oldState: "open",
    }),
  );
  anchor = new DOMRect(0, 0, 32, 32);
  fireEvent(window, new Event("resize"));
  expect(menu).toHaveStyle({ left: "372px", top: "140px" });
  view.unmount();
});
