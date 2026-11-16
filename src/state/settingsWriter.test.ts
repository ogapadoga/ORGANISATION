import { expect, it, vi } from "vitest";
import { SettingsWriter } from "./settingsWriter";
it("coalesces slider changes and flushes the final value on leaving the page", async () => {
  const save = vi.fn(async () => {});
  const writer = new SettingsWriter(save, vi.fn());
  for (let i = 0; i < 100; i++)
    writer.update({ thumbnail_overlay_strength: i }, [], true);
  expect(save).not.toHaveBeenCalled();
  await writer.flush();
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith({ thumbnail_overlay_strength: 99 }, []);
});
it("serializes slow writes so older values cannot finish after newer values", async () => {
  let release: () => void = () => {};
  const first = new Promise<void>((r) => {
    release = r;
  });
  const save = vi
    .fn()
    .mockImplementationOnce(() => first)
    .mockResolvedValue(undefined);
  const writer = new SettingsWriter(save, vi.fn());
  writer.update({ thumbnail_shadow: 1 });
  await Promise.resolve();
  writer.update({ thumbnail_shadow: 9 });
  expect(save).toHaveBeenCalledTimes(1);
  release();
  await writer.flush();
  expect(save.mock.calls.map((c) => c[0])).toEqual([
    { thumbnail_shadow: 1 },
    { thumbnail_shadow: 9 },
  ]);
});
it("reports storage failure and allows the next edit to save", async () => {
  const failed = vi.fn();
  const save = vi
    .fn()
    .mockRejectedValueOnce(new Error("disk full"))
    .mockResolvedValue(undefined);
  const writer = new SettingsWriter(save, failed);
  writer.update({ thumbnail_shadow: 2 });
  await expect(writer.flush()).rejects.toThrow("disk full");
  expect(failed).toHaveBeenCalledWith(expect.stringContaining("free space"));
  writer.update({ thumbnail_shadow: 3 });
  await writer.flush();
  expect(save).toHaveBeenLastCalledWith({ thumbnail_shadow: 3 }, []);
});

it("retains failed keys and newer typing together for an explicit retry", async () => {
  let reject!: (error: Error) => void;
  const save = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>((_, fail) => {
          reject = fail;
        }),
    )
    .mockResolvedValue(undefined);
  const failed = vi.fn();
  const writer = new SettingsWriter(save, failed);
  writer.update({ label: "older", strength: 3 });
  const first = writer.flush();
  writer.update({ label: "", other: 5 }, [], true);
  reject(new Error("disk full"));
  await expect(first).rejects.toThrow("disk full");
  await writer.flush();
  expect(save).toHaveBeenLastCalledWith(
    { label: "", strength: 3, other: 5 },
    [],
  );
  expect(failed).toHaveBeenCalledTimes(1);
});
it("retries failed sections without requiring another edit", async () => {
  const save = vi
    .fn()
    .mockRejectedValueOnce(new Error("busy"))
    .mockResolvedValue(undefined);
  const writer = new SettingsWriter(save, vi.fn());
  const sections = [
    {
      id: "blush",
      name: "Pending name",
      color: "#ffffff",
      position: 0,
      isVisible: true,
      createdAt: "fixture",
      updatedAt: "fixture",
    },
  ];
  writer.update({}, sections, true);
  await expect(writer.flush()).rejects.toThrow("busy");
  await writer.flush();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith({}, sections);
});

it("does not strand edits accepted immediately after an empty flush", async () => {
  const save = vi.fn(async () => {});
  const writer = new SettingsWriter(save, vi.fn());
  const empty = writer.flush();
  writer.update({ thumbnail_shadow: 4 });
  await empty;
  await writer.flush();
  expect(save).toHaveBeenCalledWith({ thumbnail_shadow: 4 }, []);
});

it("keeps a newer sections snapshot when an older save fails", async () => {
  let reject!: (error: Error) => void;
  const save = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>((_, fail) => {
          reject = fail;
        }),
    )
    .mockResolvedValue(undefined);
  const writer = new SettingsWriter(save, vi.fn());
  const original = [
    {
      id: "blush",
      name: "Original",
      color: "#fff",
      position: 0,
      isVisible: true,
      createdAt: "fixture",
      updatedAt: "fixture",
    },
  ];
  const newer = original.map((section) => ({ ...section, name: "Newest" }));
  writer.update({ thumbnail_shadow: 2 }, original, true);
  const flush = writer.flush();
  writer.update({}, newer, true);
  reject(new Error("busy"));
  await expect(flush).rejects.toThrow("busy");
  await writer.flush();
  expect(save).toHaveBeenLastCalledWith({ thumbnail_shadow: 2 }, newer);
});

it("waits for a debounced edit queued in the save acknowledgement microtask", async () => {
  let acknowledge!: () => void;
  let acknowledgeSecond!: () => void;
  const firstSave = new Promise<void>((resolve) => {
    acknowledge = resolve;
  });
  const secondSave = new Promise<void>((resolve) => {
    acknowledgeSecond = resolve;
  });
  const save = vi
    .fn()
    .mockReturnValueOnce(firstSave)
    .mockReturnValueOnce(secondSave);
  const writer = new SettingsWriter(save, vi.fn());
  writer.update({ thumbnail_shadow: 1 }, [], true);
  const flushed = vi.fn();
  const flush = writer.flush().then(flushed);
  // Registered after drain's await: this edit arrives after its final loop check.
  void firstSave.then(() => writer.update({ thumbnail_shadow: 7 }, [], true));
  acknowledge();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(save).toHaveBeenLastCalledWith({ thumbnail_shadow: 7 }, []);
  expect(flushed).not.toHaveBeenCalled();
  acknowledgeSecond();
  await flush;
  expect(flushed).toHaveBeenCalledTimes(1);
});
