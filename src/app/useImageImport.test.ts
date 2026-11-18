import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { open } from "@tauri-apps/plugin-dialog";
import { defaultSections, makeFixtures } from "../services/fixtures";
import { useImageImport } from "./useImageImport";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
beforeEach(() => vi.mocked(open).mockReset());

function setup(focus: string | null = null) {
  const catalogue = {
    sections: defaultSections,
    portraits: makeFixtures(3),
    settings: {},
  };
  const notify = vi.fn();
  return {
    catalogue,
    notify,
    ...renderHook(() => useImageImport({ catalogue, focus, notify })),
  };
}

function files(...names: string[]): FileList {
  const list = names.map((name) => new File(["synthetic"], name));
  return {
    ...list,
    length: list.length,
    item: (index) => list[index] ?? null,
    [Symbol.iterator]: () => list[Symbol.iterator](),
  };
}

it("keeps cancelled selection inert and retries after a failed native picker", async () => {
  const { result, notify } = setup();
  vi.mocked(open).mockResolvedValueOnce(null);
  await act(async () => result.current.pick("powder"));
  expect(result.current.request).toBeNull();
  vi.mocked(open).mockRejectedValueOnce(new Error("Picker unavailable"));
  await act(async () => result.current.pick("powder"));
  expect(result.current.request).toBeNull();
  expect(notify).toHaveBeenCalledWith("Picker unavailable", "error");
  vi.mocked(open).mockResolvedValueOnce(["synthetic-a.png", "synthetic-b.jpg"]);
  await act(async () => result.current.pick("powder"));
  expect(result.current.request).toMatchObject({
    sectionId: "powder",
    sources: ["synthetic-a.png", "synthetic-b.jpg"],
  });
  expect(open).toHaveBeenLastCalledWith(
    expect.objectContaining({ multiple: true, directory: false }),
  );
});

it("preserves the chosen portrait and single-file constraint for replacement", async () => {
  const { result, catalogue } = setup();
  const portrait = catalogue.portraits[0];
  vi.mocked(open).mockResolvedValueOnce("synthetic.png");
  await act(async () => result.current.pick(portrait.sectionId, portrait));
  expect(open).toHaveBeenCalledWith(
    expect.objectContaining({
      multiple: false,
      title: "Replace portrait photo",
    }),
  );
  expect(result.current.request).toEqual({
    sources: ["synthetic.png"],
    sectionId: portrait.sectionId,
    portrait,
  });
});

it("routes a nested card drop to its album and a column drop to new portraits", () => {
  const { result, catalogue, notify } = setup("cream");
  const section = document.createElement("section");
  section.dataset.sectionId = "powder";
  const card = document.createElement("div");
  card.dataset.portraitId = catalogue.portraits[0].id;
  const image = document.createElement("img");
  card.append(image);
  section.append(card);
  const batch = files("a.png", "b.jpg");
  act(() => result.current.drop(batch, image));
  expect(result.current.request?.portrait).toBe(catalogue.portraits[0]);
  expect(result.current.request?.sources).toHaveLength(2);
  expect(notify).not.toHaveBeenCalled();
  act(() => result.current.setRequest(null));
  act(() => result.current.drop(batch, section));
  expect(result.current.request?.sectionId).toBe("powder");
  expect(result.current.request?.sources).toHaveLength(2);
  expect(result.current.request?.portrait).toBeUndefined();
});

it("uses the focused category for blank-space drops and the first category without focus", () => {
  const focused = setup("cream");
  act(() => focused.result.current.drop(files("a.png"), null));
  expect(focused.result.current.request?.sectionId).toBe("cream");
  focused.unmount();
  const overview = setup();
  act(() => overview.result.current.drop(files("a.png"), null));
  expect(overview.result.current.request?.sectionId).toBe(
    defaultSections[0].id,
  );
});

it("keeps a pending picker exclusive and reports competing drops and pickers", async () => {
  const { result, notify } = setup();
  let choose!: (path: string) => void;
  vi.mocked(open).mockReturnValueOnce(
    new Promise((resolve) => {
      choose = resolve;
    }),
  );
  let picking!: Promise<void>;
  act(() => {
    picking = result.current.pick("powder");
  });
  await act(async () => result.current.pick("cream"));
  act(() => result.current.drop(files("wrong.png"), null));
  expect(open).toHaveBeenCalledOnce();
  expect(result.current.request).toBeNull();
  expect(notify).toHaveBeenCalledWith(
    expect.stringMatching(/finish.*import|import.*progress/i),
  );
  await act(async () => {
    choose("intended.png");
    await picking;
  });
  expect(result.current.request).toMatchObject({
    sources: ["intended.png"],
    sectionId: "powder",
  });
});

it("does not replace a reviewed import until it has closed", async () => {
  const { result, notify } = setup();
  act(() => result.current.drop(files("first.png"), null));
  const first = result.current.request;
  act(() => result.current.drop(files("second.png", "third.png"), null));
  await act(async () => result.current.pick("cream"));
  expect(result.current.request).toBe(first);
  expect(open).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalled();
  act(() => result.current.setRequest(null));
  act(() => result.current.drop(files("second.png"), null));
  expect(result.current.request?.sources[0]).toMatchObject({
    name: "second.png",
  });
});
