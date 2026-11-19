import { readFile, writeFile, rename, mkdir, stat } from "node:fs/promises";
import {
  resolve,
  relative,
  isAbsolute,
  join,
  toNamespacedPath,
} from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

export const project = resolve(import.meta.dirname, "../..");
export const base = join(project, "test-data", "stress-48h");
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export function random(seed) {
  let state = seed >>> 0 || 1;
  return {
    next() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 4294967296;
    },
    get state() {
      return state;
    },
  };
}
export function stageAt(milliseconds) {
  const hours = milliseconds / 3600000;
  return hours < 4
    ? "baseline-and-assault"
    : hours < 12
      ? "images-and-deletion"
      : hours < 20
        ? "2d-rendering-and-navigation"
        : hours < 28
          ? "seeded-chaos"
          : hours < 36
            ? "recovery-and-restarts"
            : hours < 44
              ? "mixed-regressions"
              : "final-validation";
}
export function qualification(state) {
  const reasons = [];
  if (
    !Number.isFinite(state.activeMilliseconds) ||
    state.activeMilliseconds < 172800000
  )
    reasons.push("Fewer than 48 hours of measured active workloads");
  if (
    !Number.isFinite(state.longestHeartbeatGapMs) ||
    state.longestHeartbeatGapMs < 0 ||
    state.longestHeartbeatGapMs > 120000
  )
    reasons.push("Heartbeat interruption");
  if (state.failure || state.priorFailures?.length)
    reasons.push(
      "Failures require review; a repaired build needs its own 48-hour qualification",
    );
  if (!(
    state.counts?.cycles >= 100 &&
    state.counts?.pastes >= 1000 &&
    state.counts?.uiActions >= 10000 &&
    state.counts?.restartChecks >= 24
  ))
    reasons.push("Insufficient completed workload/restart coverage");
  return reasons;
}
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export function capturedBuild(sha256, registry) {
  const record =
    registry?.version === 1 &&
    registry.builds?.find(
      (entry) =>
        entry.sha256 === sha256 &&
        entry.folderDispatch === "captured-no-os-launch",
    );
  assert.ok(
    record,
    "Refusing stress binary without a verified no-external-launch build attestation",
  );
  return record;
}
export async function requireCapturedBuild(binary) {
  const registry = JSON.parse(
    await readFile(
      join(project, "quality-reports", "stress-48h", "guarded-builds.json"),
      "utf8",
    ),
  );
  return capturedBuild(hash(await readFile(binary)), registry);
}
export function scoped(root, path) {
  const full = resolve(path),
    // Rust canonical paths on Windows use \\?\ drive/UNC syntax. Compare both
    // sides in that same namespace before applying the unchanged boundary guard.
    part = relative(toNamespacedPath(resolve(root)), toNamespacedPath(full));
  assert.ok(
    part && !part.startsWith("..") && !isAbsolute(part),
    `Out-of-scope path: ${full}`,
  );
  return full;
}
export function duration(args) {
  const raw = args[args.indexOf("--seconds") + 1];
  const seconds = args.includes("--seconds") ? Number(raw) : 48 * 3600;
  assert.ok(
    Number.isInteger(seconds) && seconds >= 30 && seconds <= 172800,
    "Duration must be 30–172800 seconds",
  );
  return seconds;
}
export async function atomic(path, value) {
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2));
  for (let i = 0; ; i++) {
    try {
      await rename(temp, path);
      return;
    } catch (error) {
      if (i === 8 || !["EPERM", "EACCES", "EBUSY"].includes(error.code))
        throw error;
      await sleep(40 * (i + 1));
    }
  }
}
export async function load(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}
export async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
export async function directory(path) {
  await mkdir(path, { recursive: true });
  return path;
}
export function stableState(data, boards, notes) {
  return hash(
    JSON.stringify({
      portraits: data.portraits
        .map((p) => ({
          id: p.id,
          name: p.displayName,
          section: p.sectionId,
          photo: p.thumbnailPath,
          folder: p.linkedFolderPath,
          notes: p.notes,
          order: p.sortOrder,
          tags: [...(p.tagIds ?? [])].sort(),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      sections: data.sections,
      boards: boards
        .map((b) => ({
          id: b.id,
          name: b.displayName,
          title: b.displayTitle,
          photo: b.thumbnailPath,
          folder: b.linkedFolderPath,
          notes: b.notes,
          order: b.sortOrder,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
      notes: notes
        .map((n) => ({ ...n }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    }),
  );
}
