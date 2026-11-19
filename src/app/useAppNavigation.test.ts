import { registerPageLeave } from "./pageLeave";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useAppNavigation } from "./useAppNavigation";

function setup(laptop = false) {
  const options = {
    laptop,
    beforeNavigate: vi.fn(),
    flushSettings: vi.fn(async (): Promise<void> => undefined),
    notify: vi.fn(),
  };
  return { ...renderHook(() => useAppNavigation(options)), options };
}

it("does not mount a destination until the current page and settings have persisted", async () => {
  let finishPage!: () => void;
  let finishSettings!: () => void;
  const stop = registerPageLeave(
    () =>
      new Promise<void>((resolve) => {
        finishPage = resolve;
      }),
  );
  const { result, options } = setup();
  options.flushSettings.mockReturnValue(
    new Promise((resolve) => {
      finishSettings = resolve;
    }),
  );
  act(() => result.current.navigate("boards"));
  expect(options.beforeNavigate).toHaveBeenCalledOnce();
  expect(options.flushSettings).not.toHaveBeenCalled();
  expect(result.current.page).toBe("portraits");
  await act(async () => finishPage());
  expect(options.flushSettings).toHaveBeenCalledOnce();
  expect(result.current.boardsVisited).toBe(false);
  await act(async () => finishSettings());
  expect(result.current.page).toBe("boards");
  expect(result.current.boardsVisited).toBe(true);
  stop();
});

it.each(["page leave", "settings"] as const)(
  "retains the page after a %s failure and permits a successful retry",
  async (stage) => {
    const { result, options } = setup();
    const failure = new Error("Storage unavailable");
    const stop =
      stage === "page leave"
        ? registerPageLeave(
            vi.fn(async () => {}).mockRejectedValueOnce(failure),
          )
        : undefined;
    if (!stop) options.flushSettings.mockRejectedValueOnce(failure);
    await act(async () => result.current.navigate("boards"));
    expect(result.current.page).toBe("portraits");
    expect(result.current.boardsVisited).toBe(false);
    expect(options.notify).toHaveBeenCalledWith(failure.message, "error");
    await act(async () => result.current.navigate("boards"));
    expect(result.current.page).toBe("boards");
    stop?.();
  },
);

it("refuses desktop destinations before side effects in the laptop edition", async () => {
  const { result, options } = setup(true);
  for (const page of [
    "boards",
    "tags",
    "room",
    "customise",
    "tools",
    "power",
  ] as const)
    act(() => result.current.navigate(page));
  expect(options.beforeNavigate).not.toHaveBeenCalled();
  expect(options.flushSettings).not.toHaveBeenCalled();
  expect(result.current.page).toBe("portraits");
  await act(async () => result.current.navigate("backups"));
  expect(result.current.page).toBe("backups");
});

it("remembers Room as a collection's origin and clears it for the Tags hub", async () => {
  const { result } = setup();
  await act(async () => result.current.navigate("room"));
  await act(async () => result.current.openTag("one"));
  expect(result.current.tagOrigin).toBe("room");
  await act(async () => result.current.openTag("two"));
  expect(result.current.tagPageId).toBe("two");
  expect(result.current.tagOrigin).toBe("room");
  await act(async () => result.current.openTagsHub());
  expect(result.current.tagPageId).toBeNull();
  expect(result.current.tagOrigin).toBe("tags");
});

it("keeps the newest navigation when persistence completes out of order", async () => {
  const { result, options } = setup();
  let finishOld!: () => void;
  options.flushSettings.mockReturnValueOnce(
    new Promise((resolve) => {
      finishOld = resolve;
    }),
  );
  await act(async () => result.current.navigate("boards"));
  await act(async () => result.current.navigate("backups"));
  expect(result.current.page).toBe("backups");
  await act(async () => finishOld());
  expect(result.current.page).toBe("backups");
  expect(result.current.boardsVisited).toBe(false);
});

it("does not change the current collection when its navigation save fails", async () => {
  const { result, options } = setup();
  await act(async () => result.current.openTag("one"));
  options.flushSettings.mockRejectedValueOnce(new Error("Disk unavailable"));
  await act(async () => result.current.openTag("two"));
  expect(result.current.tagPageId).toBe("one");
  expect(options.notify).toHaveBeenCalledWith("Disk unavailable", "error");
  await act(async () => result.current.openTagsHub());
  expect(result.current.tagPageId).toBeNull();
});

it("keeps Notes mounted until its leave barrier finishes", async () => {
  const page = "notes";
  const { result } = setup();
  await act(async () => result.current.navigate(page));
  let release!: () => void;
  const stop = registerPageLeave(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  act(() => result.current.navigate("boards"));
  expect(result.current.page).toBe(page);
  await act(async () => release());
  expect(result.current.page).toBe("boards");
  stop();
});
it("keeps Notes open after a failed draft flush and retries before leaving", async () => {
  const { result, options } = setup();
  await act(async () => result.current.navigate("notes"));
  const flush = vi
    .fn()
    .mockRejectedValueOnce(new Error("Draft failed"))
    .mockResolvedValue(undefined);
  const stop = registerPageLeave(flush);
  await act(async () => result.current.navigate("boards"));
  expect(result.current.page).toBe("notes");
  expect(options.notify).toHaveBeenCalledWith("Draft failed", "error");
  await act(async () => result.current.navigate("boards"));
  expect(result.current.page).toBe("boards");
  stop();
});
