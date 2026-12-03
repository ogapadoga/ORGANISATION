import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { defaultSections, makeFixtures } from "./services/fixtures";
const { setZenFullscreen } = vi.hoisted(() => ({
  setZenFullscreen: vi.fn(async () => undefined),
}));
vi.mock("./features/zen/native", () => ({ setZenFullscreen }));
vi.mock("./services/catalogue", () => ({
  catalogue: {
    load: vi.fn(async () => ({
      sections: defaultSections,
      portraits: makeFixtures(90),
      settings: {},
    })),
    settings: vi.fn(async () => {}),
  },
}));
import App from "./App";
import { catalogue } from "./services/catalogue";
it("keeps the catalogue navigation tools available without Navigator or Review", async () => {
  render(<App />);
  await screen.findByRole("main", { name: "Portrait canvas" });
  expect(
    screen.queryByRole("button", { name: /navigator|review portraits/i }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reset view" })).toBeEnabled();
});
it("keeps the laptop edition in three columns and hides desktop destinations", async () => {
  vi.mocked(catalogue.load).mockResolvedValueOnce({
    edition: "laptop",
    sections: defaultSections,
    portraits: makeFixtures(30),
    settings: { last_view_mode: "focus", last_focused_section_id: "powder" },
  });
  render(<App />);
  await screen.findByRole("button", { name: "Transfer workspace…" });
  const gallery = screen.getByRole("main");
  expect(gallery.querySelectorAll(".section:not([hidden])")).toHaveLength(3);
  expect(
    screen.queryByRole("navigation", { name: "Section focus" }),
  ).not.toBeInTheDocument();
  for (const name of ["Room", "Collections", "Studio tools", "Appearance"])
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show Blush category" }));
  expect(gallery.querySelectorAll(".section:not([hidden])")).toHaveLength(3);
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("keeps category row counts independent without moving the view, and retains choices through focus and Auto", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const gallery = screen.getByRole("main");
  fireEvent.click(
    screen.getByRole("button", { name: "Section actions for Blush" }),
  );
  gallery.scrollTop = Number(gallery.dataset.panOriginY) + 800;
  fireEvent.scroll(gallery);
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "Photos per row for Blush" }),
    { target: { value: "5" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Section actions for Powder" }),
  );
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "Photos per row for Powder" }),
    { target: { value: "7" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Section actions for Cream" }),
  );
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "Photos per row for Cream" }),
    { target: { value: "" } },
  );
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "Photos per row for Cream" }),
    { target: { value: "6" } },
  );
  expect(
    [...gallery.querySelectorAll<HTMLElement>(".virtual-grid")].map(
      (el) => el.dataset.columns,
    ),
  ).toEqual(["5", "7", "6"]);
  expect(gallery.scrollTop).toBe(Number(gallery.dataset.panOriginY) + 800);
  expect(gallery).toHaveAttribute("data-zoom-scale", String(96 / 72));
  fireEvent.click(screen.getByRole("button", { name: "Powder" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Section actions for Powder" }),
  );
  expect(
    screen.getByRole("spinbutton", { name: "Photos per row for Powder" }),
  ).toHaveValue(null);
  expect(gallery).toHaveAttribute("data-zoom-scale", "1");
  expect(
    Number(
      gallery.querySelector<HTMLElement>(".section:not([hidden]) .virtual-grid")
        ?.dataset.columns,
    ),
  ).toBeGreaterThan(7);
  fireEvent.click(screen.getByRole("button", { name: "ALL" }));
  expect(
    [...gallery.querySelectorAll<HTMLElement>(".virtual-grid")].map(
      (el) => el.dataset.columns,
    ),
  ).toEqual(["5", "7", "6"]);
  await waitFor(() =>
    expect(catalogue.settings).toHaveBeenCalledWith(
      expect.objectContaining({
        portrait_columns_blush: 5,
        portrait_columns_powder: 7,
        portrait_columns_cream: 6,
      }),
      [],
    ),
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use automatic photos per row for Powder",
    }),
  );
  expect(
    gallery.querySelectorAll<HTMLElement>(".virtual-grid")[0].dataset.columns,
  ).toBe("5");
  expect(
    gallery.querySelectorAll<HTMLElement>(".virtual-grid")[2].dataset.columns,
  ).toBe("6");
  await waitFor(() =>
    expect(catalogue.settings).toHaveBeenCalledWith(
      { portrait_columns_powder: null },
      [],
    ),
  );
});
it("keeps focus row choices separate, and Auto fills the category without overwriting overview choices", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  fireEvent.click(
    screen.getByRole("button", { name: "Section actions for Blush" }),
  );
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "Photos per row for Blush" }),
    { target: { value: "4" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Blush" }));
  const field = () =>
    screen.getByRole("spinbutton", { name: "Photos per row for Blush" });
  expect(field()).toHaveValue(null);
  fireEvent.change(field(), { target: { value: "9" } });
  fireEvent.click(screen.getByRole("button", { name: "ALL" }));
  expect(field()).toHaveValue(4);
  fireEvent.click(screen.getByRole("button", { name: "Blush" }));
  expect(field()).toHaveValue(9);
  fireEvent.click(
    screen.getByRole("button", {
      name: "Use automatic photos per row for Blush",
    }),
  );
  expect(field()).toHaveValue(null);
  await waitFor(() =>
    expect(catalogue.settings).toHaveBeenCalledWith(
      expect.objectContaining({
        portrait_focus_columns_blush: null,
      }),
      [],
    ),
  );
  expect(catalogue.settings).toHaveBeenCalledWith(
    expect.objectContaining({ portrait_columns_blush: 4 }),
    [],
  );
});
it("limits Delete all to a selected category and reviews its complete count", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  fireEvent.click(screen.getByText("Tools"));
  expect(
    screen.getByRole("button", { name: /^Delete all in / }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Powder" }));
  fireEvent.click(screen.getByRole("button", { name: /^Delete all in / }));
  expect(
    screen.getByRole("dialog", { name: "Type Delete to continue" }),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText("Type Delete"), {
    target: { value: "Delete" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to confirmation" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Delete all portraits?" });
  expect(dialog).toHaveTextContent("30 portraits");
  expect(dialog).toHaveTextContent("Powder");
  expect(dialog).toHaveTextContent(
    "Search and view filters do not limit this action",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("opens portrait menus at each click position and lets a second right click target another portrait", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const [first, second] = within(
    screen.getByRole("listbox", { name: "Blush portraits" }),
  ).getAllByRole("option");
  fireEvent.contextMenu(first, { clientX: 330, clientY: 25 });
  expect(screen.getByRole("menu")).toHaveStyle({
    position: "fixed",
    left: "336px",
    top: "31px",
  });
  expect(screen.getByRole("menu")).toHaveAccessibleName(
    `Actions for ${first.getAttribute("aria-label")}`,
  );
  fireEvent.pointerDown(second, { button: 2 });
  fireEvent.contextMenu(second, { clientX: 510, clientY: 70 });
  expect(screen.getByRole("menu")).toHaveStyle({ left: "516px", top: "76px" });
  expect(screen.getByRole("menu")).toHaveAccessibleName(
    `Actions for ${second.getAttribute("aria-label")}`,
  );
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});
it("Fit on Screen restores 100% zoom and all scroll positions while retaining focus", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  fireEvent.click(screen.getByRole("button", { name: "Blush" }));
  const gallery = screen.getByRole("main");
  gallery.scrollLeft = Number(gallery.dataset.panOriginX) + 400;
  gallery.scrollTop = Number(gallery.dataset.panOriginY) + 600;
  for (const scroller of gallery.querySelectorAll<HTMLElement>(
    ".section-scroll",
  ))
    scroller.scrollTop = 300;
  fireEvent.contextMenu(screen.getByRole("button", { name: "Blush" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Fit on Screen" }));
  expect(gallery).toHaveAttribute("data-zoom-scale", "1");
  expect(gallery.scrollLeft).toBe(Number(gallery.dataset.panOriginX));
  expect(gallery.scrollTop).toBe(Number(gallery.dataset.panOriginY));
  expect(
    [...gallery.querySelectorAll<HTMLElement>(".section-scroll")].map(
      (el) => el.scrollTop,
    ),
  ).toEqual([0, 0, 0]);
  expect(screen.getByRole("button", { name: "Blush" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(catalogue.settings).toHaveBeenCalledWith(
      expect.objectContaining({ portrait_size: 72 }),
      [],
    ),
  );
});

it("offers Fit on Screen on blank space and All", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const gallery = screen.getByRole("main");
  fireEvent.contextMenu(gallery);
  expect(screen.getByRole("menuitem", { name: "Fit on Screen" })).toBeVisible();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  expect(gallery).toHaveAttribute("data-zoom-scale", String(96 / 72));
  const all = screen.getByRole("button", { name: "ALL" });
  fireEvent.keyDown(all, { key: "F10", shiftKey: true });
  fireEvent.click(screen.getByRole("menuitem", { name: "Fit on Screen" }));
  expect(gallery).toHaveAttribute("data-zoom-scale", "1");
});
it("places each View menu at its cursor position and anchors keyboard menus to the focused control", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const gallery = screen.getByRole("main");
  fireEvent.contextMenu(gallery, { clientX: 200, clientY: 260 });
  expect(screen.getByRole("menu", { name: "Actions for View" })).toHaveStyle({
    left: "206px",
    top: "266px",
    position: "fixed",
  });
  fireEvent.pointerDown(gallery, { button: 2 });
  fireEvent.contextMenu(gallery, { clientX: 470, clientY: 340 });
  expect(screen.getAllByRole("menu")).toHaveLength(1);
  expect(screen.getByRole("menu")).toHaveStyle({ left: "476px", top: "346px" });
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  const all = screen.getByRole("button", { name: "ALL" });
  vi.spyOn(all, "getBoundingClientRect").mockReturnValue(
    new DOMRect(170, 80, 100, 30),
  );
  fireEvent.keyDown(all, { key: "F10", shiftKey: true });
  expect(screen.getByRole("menu")).toHaveStyle({ left: "176px", top: "116px" });
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  fireEvent.contextMenu(gallery, { clientX: 320, clientY: 420 });
  expect(screen.getByRole("menu")).toHaveStyle({ left: "326px", top: "426px" });
});
it("headings focus their category, repeated selection stays focused, and menus do not focus", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const gallery = within(screen.getByRole("main", { name: "Portrait canvas" }));
  const focus = within(
    screen.getByRole("navigation", { name: "Section focus" }),
  );
  fireEvent.click(
    within(gallery.getByRole("region", { name: "Blush" })).getByRole("button", {
      name: "Section actions for Blush",
    }),
  );
  expect(gallery.getAllByRole("region")).toHaveLength(3);
  fireEvent.click(
    screen.getByRole("button", { name: /^More section actions/ }),
  );
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  for (const name of ["Blush", "Powder", "Cream"]) {
    fireEvent.click(focus.getByRole("button", { name: "ALL" }));
    fireEvent.click(
      within(gallery.getByRole("region", { name })).getByRole("button", {
        name: `Show ${name} category`,
      }),
    );
    expect(gallery.getAllByRole("region")).toHaveLength(1);
    expect(gallery.getByRole("region", { name })).toBeVisible();
    fireEvent.click(focus.getByRole("button", { name }));
    expect(focus.getByRole("button", { name })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(gallery.getAllByRole("region")).toHaveLength(1);
  }
});
it("launches the application shell", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  expect(
    screen.getByRole("heading", { name: "Portrait catalogue." }),
  ).toBeInTheDocument();
});
it("returns focus to Tools after Escape closes Momentum Pan", async () => {
  render(<App />);
  const trigger = await screen.findByText("Tools");
  Object.defineProperty(trigger, "offsetParent", { value: document.body });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Momentum Pan" }));
  expect(
    screen.getByRole("region", { name: "Momentum Pan settings" }),
  ).toBeVisible();
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(
    screen.queryByRole("region", { name: "Momentum Pan settings" }),
  ).not.toBeInTheDocument();
});
it("enters and leaves Zen Mode with F11, the exit control, and Escape", async () => {
  setZenFullscreen.mockClear();
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  fireEvent.keyDown(document, { key: "F11" });
  await waitFor(() => expect(setZenFullscreen).toHaveBeenCalledWith(true));
  expect(screen.getByRole("button", { name: "Exit Zen Mode" })).toBeVisible();
  expect(screen.getByRole("main").closest(".editorial-gallery")).toHaveClass(
    "zen-mode",
  );
  fireEvent.click(screen.getByRole("button", { name: "Exit Zen Mode" }));
  await waitFor(() => expect(setZenFullscreen).toHaveBeenLastCalledWith(false));
  expect(
    screen.queryByRole("button", { name: "Exit Zen Mode" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Enter Zen Mode" }));
  await waitFor(() => expect(setZenFullscreen).toHaveBeenLastCalledWith(true));
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(setZenFullscreen).toHaveBeenLastCalledWith(false));
});
it("switches the catalogue to the Gallery Wall, saves it, and restores it", async () => {
  const view = render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const gallery = screen.getByRole("main");
  const rowHeight = () =>
    Number(
      gallery.querySelector<HTMLElement>(".virtual-grid")?.dataset.rowHeight,
    );
  const cardsRow = rowHeight();
  expect(gallery).toHaveClass("display-cards");
  fireEvent.click(screen.getByRole("button", { name: "Gallery Wall" }));
  expect(gallery).toHaveClass("display-wall");
  expect(screen.getByRole("button", { name: "Gallery Wall" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Names move over the photo, so each row is shorter than a card row.
  expect(rowHeight()).toBeLessThan(cardsRow);
  await waitFor(() =>
    expect(catalogue.settings).toHaveBeenCalledWith(
      expect.objectContaining({ catalogue_display: "wall" }),
      [],
    ),
  );
  view.unmount();
  vi.mocked(catalogue.load).mockResolvedValueOnce({
    sections: defaultSections,
    portraits: makeFixtures(90),
    settings: { catalogue_display: "wall" },
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  expect(screen.getByRole("main")).toHaveClass("display-wall");
  fireEvent.click(screen.getByRole("button", { name: "Gallery Wall" }));
  expect(screen.getByRole("main")).toHaveClass("display-cards");
});
it("expands each focused section and restores all three", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  for (const name of ["Blush", "Powder", "Cream"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(
      screen
        .getAllByRole("region")
        .filter(
          (region) => region.getAttribute("aria-label") !== "Notifications",
        ),
    ).toHaveLength(1);
    expect(screen.getByRole("main")).toHaveClass("focus");
  }
  fireEvent.click(screen.getByRole("button", { name: "ALL" }));
  expect(
    screen
      .getAllByRole("region")
      .filter(
        (region) => region.getAttribute("aria-label") !== "Notifications",
      ),
  ).toHaveLength(3);
  expect(screen.getByRole("main")).not.toHaveClass("focus");
});
it("section menu opens the existing add workflow for the chosen section", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  fireEvent.click(
    screen.getByRole("button", { name: "Section actions for Powder" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: /^More section actions/ }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Add Portrait" }));
  expect(screen.getByRole("combobox", { name: "Section" })).toHaveValue(
    "powder",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("preserves selection across focus changes", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  fireEvent.click(screen.getByRole("option", { name: "Portrait 0001" }));
  fireEvent.click(screen.getByRole("button", { name: "Powder" }));
  expect(screen.getByRole("region", { name: "Powder" })).toHaveTextContent(
    "30 portraits",
  );
  fireEvent.click(screen.getByRole("button", { name: "ALL" }));
  await waitFor(() =>
    expect(
      screen.getByRole("option", { name: "Portrait 0001" }),
    ).toHaveAttribute("aria-selected", "true"),
  );
});

it("keeps Customise open after a failed settings flush and retries the pending edit before opening Settings", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Appearance" }));
  const radius = await screen.findByRole("slider", { name: "Corner radius" });
  vi.mocked(catalogue.settings).mockRejectedValueOnce(
    new Error("fixture disk unavailable"),
  );
  fireEvent.change(radius, { target: { value: "18" } });
  fireEvent.click(
    screen.getAllByRole("button", { name: "Catalogue settings" })[0],
  );
  await screen.findByText(
    /Appearance\/settings could not be saved:.*fixture disk unavailable/,
  );
  expect(
    screen.queryByRole("dialog", { name: "Catalogue settings" }),
  ).not.toBeInTheDocument();
  expect(radius).toHaveValue("18");
  fireEvent.click(
    screen.getAllByRole("button", { name: "Catalogue settings" })[0],
  );
  await screen.findByRole("dialog", { name: "Catalogue settings" });
  expect(catalogue.settings).toHaveBeenLastCalledWith(
    { thumbnail_corner_radius: 18 },
    [],
  );
});

it("keeps archive navigation available on supporting pages and returns to the catalogue", async () => {
  render(<App />);
  const nav = await screen.findByRole("navigation", {
    name: "Workspace navigation",
  });
  fireEvent.click(within(nav).getByRole("button", { name: "Appearance" }));
  await screen.findByRole("slider", { name: "Corner radius" });
  expect(
    within(nav).getByRole("button", { name: "Appearance" }),
  ).toHaveAttribute("aria-current", "page");
  fireEvent.click(within(nav).getByRole("button", { name: "Catalogue" }));
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  expect(
    within(nav).getByRole("button", { name: "Catalogue" }),
  ).toHaveAttribute("aria-current", "page");
  expect(
    screen
      .getAllByRole("region")
      .filter(
        (region) => region.getAttribute("aria-label") !== "Notifications",
      ),
  ).toHaveLength(3);
});

it("keeps search, Import images and Add portrait out of the catalogue header", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  expect(
    screen.queryByRole("textbox", { name: "Search portraits" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Import images$/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Add portrait" }),
  ).not.toBeInTheDocument();
});

it("makes catalogue Photo, Names and Folders modes exclusive and toggles the active mode off", async () => {
  document.elementFromPoint = vi.fn(() => null);
  render(<App />);
  await screen.findByRole("heading", { name: "Portrait catalogue." });
  const names = [
    "Photo Installation Mode",
    "Name Editing Mode",
    "Folder Linking Mode",
  ];
  for (const name of names) {
    fireEvent.click(screen.getByRole("button", { name }));
    for (const candidate of names)
      expect(screen.getByRole("button", { name: candidate })).toHaveAttribute(
        "aria-pressed",
        String(candidate === name),
      );
  }
  fireEvent.click(screen.getByRole("button", { name: names[2] }));
  for (const name of names)
    expect(screen.getByRole("button", { name })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
});
