import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { recoveryDrafts as store } from "./draft";
import { validDraft, validNote } from "./draftCodec";
import { newNote } from "./service";
const key = "notes-fixture-library-a";
beforeEach(() => {
  localStorage.clear();
  store.configure(key);
});
afterEach(() => vi.restoreAllMocks());
const envelope = () => ({
  kind: "project_note" as const,
  base: null,
  draft: { ...newNote(), body: "keep" },
});
it("validates envelopes and every nested native note field without unsafe casts", () => {
  const a = envelope();
  expect(validDraft(a)).toBe(true);
  for (const draft of [
    null,
    { ...a.draft, id: "bad" },
    {
      ...a.draft,
      items: [{ id: crypto.randomUUID(), text: "x", checked: "yes" }],
    },
    { ...a.draft, labels: ["Work", "work"] },
    { ...a.draft, labels: ["bad\nlabel"] },
    { ...a.draft, color: "unknown" },
    { ...a.draft, state: "oops" },
    { ...a.draft, revision: -1 },
    { ...a.draft, position: 1e9 + 1 },
    { ...a.draft, updatedAt: 0.2 },
    { ...a.draft, title: "x".repeat(201) },
    { ...a.draft, body: "\0" },
    { ...a.draft, extra: 1 },
  ]) {
    expect(validNote(draft)).toBe(false);
  }
  expect(validNote({ ...a.draft, title: "😀".repeat(200) })).toBe(true);
  expect(validDraft({ ...a, kind: "other" })).toBe(false);
  expect(
    validDraft({ ...a, base: { ...a.draft, id: crypto.randomUUID() } }),
  ).toBe(false);
  const item = { id: crypto.randomUUID(), text: "", checked: false };
  expect(validNote({ ...a.draft, items: [item, item] })).toBe(false);
  expect(
    validNote({
      ...a.draft,
      items: Array.from({ length: 200 }, () => ({
        ...item,
        id: crypto.randomUUID(),
        text: "😀".repeat(2000),
      })),
    }),
  ).toBe(false);
});
it("lists valid siblings and retains exact mixed original before recovery mutations", () => {
  const a = envelope(),
    b = envelope(),
    invalid = { ...envelope(), draft: { items: "bad" } };
  const raw = JSON.stringify([invalid, a, { kind: "wrong" }, b], null, 3);
  localStorage.setItem(key, raw);
  expect(store.list()).toEqual([a, b]);
  expect(store.error()).toContain("valid sibling");
  expect(store.discard("project_note", a.draft.id, a)).toBe(true);
  expect(localStorage.getItem(key + ":unreadable-original")).toBe(raw);
  expect(store.list()).toEqual([b]);
  expect(JSON.parse(localStorage.getItem(key)!)).toContainEqual(invalid);
  expect(
    store.put(
      "project_note",
      b.draft.id,
      null,
      { ...b.draft, body: "updated" },
      "",
    ),
  ).toBe(true);
  expect(localStorage.getItem(key + ":unreadable-original")).toBe(raw);
  expect(localStorage.length).toBe(2);
});
it("never rewrites whole malformed JSON or wrong collection shape", () => {
  for (const raw of [" [ { broken JSON \n  ", '{"not":"array"}']) {
    localStorage.setItem(key, raw);
    store.configure(key);
    const a = envelope();
    expect(store.list()).toEqual([]);
    expect(store.error()).toContain("automatic recovery is unavailable");
    expect(store.put("project_note", a.draft.id, null, a.draft, "")).toBe(
      false,
    );
    expect(store.discard("project_note", a.draft.id)).toBe(false);
    expect(localStorage.getItem(key)).toBe(raw);
    if (raw.includes("broken"))
      expect(store.error()).toContain("cannot be parsed");
  }
});
it("preserves ambiguous duplicate identities without hiding unrelated drafts", () => {
  const a = envelope(),
    b = envelope();
  const raw = JSON.stringify([
    a,
    { ...a, draft: { ...a.draft, body: "other" } },
    b,
  ]);
  localStorage.setItem(key, raw);
  expect(store.list()).toEqual([b]);
  expect(store.put("project_note", a.draft.id, null, a.draft, "")).toBe(false);
  expect(localStorage.getItem(key)).toBe(raw);
});
it("reports read/write/quota/remove failures and does not report discard success", () => {
  const a = envelope();
  store.put("project_note", a.draft.id, null, a.draft, "");
  const raw = localStorage.getItem(key);
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw Error("denied read");
  });
  expect(store.list()).toEqual([]);
  expect(store.error()).toContain("could not be read");
  read.mockRestore();
  const write = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
  expect(
    store.put(
      "project_note",
      a.draft.id,
      null,
      { ...a.draft, body: "new" },
      "",
    ),
  ).toBe(false);
  expect(localStorage.getItem(key)).toBe(raw);
  write.mockRestore();
  const remove = vi
    .spyOn(Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw Error("remove denied");
    });
  expect(store.discard("project_note", a.draft.id)).toBe(false);
  expect(store.list()).toHaveLength(1);
  remove.mockRestore();
  expect(store.discard("project_note", a.draft.id)).toBe(true);
});
it("refuses mutation when retaining invalid original fails", () => {
  const a = envelope();
  const raw = JSON.stringify([a, {}]);
  localStorage.setItem(key, raw);
  const set = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    k,
    v,
  ) {
    if (k.includes(":unreadable-original")) throw Error("quota");
    set.call(this, k, v);
  });
  expect(store.discard("project_note", a.draft.id)).toBe(false);
  expect(localStorage.getItem(key)).toBe(raw);
});
it("retains empty edits and typing made while a save was pending, with obsolete acknowledgements ignored", () => {
  const a = { ...newNote(), body: "base", revision: 1 };
  const sent = { ...a, body: "sent" },
    latest = { ...a, body: "" };
  store.put("project_note", a.id, a, sent, "");
  store.put("project_note", a.id, a, latest, "");
  const saved = { ...sent, revision: 2, updatedAt: 10 };
  expect(store.acknowledge("project_note", a.id, saved, sent)).toBe(true);
  expect(store.list()[0]).toMatchObject({
    base: saved,
    draft: { body: "", revision: 2 },
  });
  expect(store.acknowledge("project_note", a.id, a, a)).toBe(true);
  expect(store.list()[0].base).toEqual(saved);
  const emptySent = store.list()[0].draft;
  expect(
    store.acknowledge(
      "project_note",
      a.id,
      { ...emptySent, revision: 3 },
      emptySent,
    ),
  ).toBe(true);
  expect(store.list()).toEqual([]);
});
it("a failed newer write prevents an older acknowledgement removing the last retained value", () => {
  const a = envelope();
  store.put("project_note", a.draft.id, null, a.draft, "");
  const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("full");
  });
  store.put("project_note", a.draft.id, null, { ...a.draft, body: "new" }, "");
  set.mockRestore();
  expect(
    store.acknowledge(
      "project_note",
      a.draft.id,
      { ...a.draft, revision: 1 },
      a.draft,
    ),
  ).toBe(false);
  expect(store.list()[0].draft.body).toBe("keep");
});
it("keeps the existing array format and configured library keys separate", () => {
  const a = envelope();
  localStorage.setItem(key, JSON.stringify([a]));
  expect(store.list()).toEqual([a]);
  store.configure("notes-fixture-library-b");
  expect(store.list()).toEqual([]);
  store.put("project_note", a.draft.id, null, { ...a.draft, body: "B" }, "");
  store.configure(key);
  expect(store.list()).toEqual([a]);
  expect(localStorage.getItem(key)).toBe(JSON.stringify([a]));
});
it("discard compares the reviewed entry before removing it", () => {
  const a = envelope();
  store.put("project_note", a.draft.id, null, a.draft, "");
  store.put(
    "project_note",
    a.draft.id,
    null,
    { ...a.draft, body: "newer" },
    "",
  );
  expect(store.discard("project_note", a.draft.id, a)).toBe(false);
  expect(store.list()[0].draft.body).toBe("newer");
});
it("verifies writes/removals rather than trusting a storage adapter that silently ignores them", () => {
  const a = envelope();
  store.put("project_note", a.draft.id, null, a.draft, "");
  const raw = localStorage.getItem(key);
  const set = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => undefined);
  expect(
    store.put(
      "project_note",
      a.draft.id,
      null,
      { ...a.draft, body: "new" },
      "",
    ),
  ).toBe(false);
  expect(localStorage.getItem(key)).toBe(raw);
  set.mockRestore();
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);
  expect(store.discard("project_note", a.draft.id)).toBe(false);
  expect(localStorage.getItem(key)).toBe(raw);
});
it("acknowledges compatible field order and rejects unpaired Unicode surrogates", () => {
  const a = envelope();
  const reversed = Object.fromEntries(Object.entries(a.draft).reverse());
  localStorage.setItem(key, JSON.stringify([{ ...a, draft: reversed }]));
  expect(
    store.acknowledge(
      "project_note",
      a.draft.id,
      { ...a.draft, revision: 1 },
      a.draft,
    ),
  ).toBe(true);
  expect(store.list()).toEqual([]);
  expect(validNote({ ...a.draft, body: "\ud800" })).toBe(false);
  expect(validNote({ ...a.draft, id: a.draft.id + "\n" })).toBe(false);
});
