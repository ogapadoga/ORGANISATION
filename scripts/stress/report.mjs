import { join, resolve } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { base, scoped, load, exists, qualification } from "./support.mjs";

const root = scoped(base, resolve(process.argv[2]));
const manifest = await load(join(root, "manifest.json")),
  state = await load(join(root, "status.json"));
const diagnosticRevisions = (await exists(
  join(root, "diagnostic-revisions.jsonl"),
))
  ? (await readFile(join(root, "diagnostic-revisions.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  : [];
const samples = [];
if (await exists(join(root, "resources.jsonl")))
  for await (const line of createInterface({
    input: createReadStream(join(root, "resources.jsonl")),
    crlfDelay: Infinity,
  })) {
    if (!line.trim()) continue;
    const item = JSON.parse(line);
    samples.push({
      WorkingBytes: item.WorkingBytes,
      PrivateBytes: item.PrivateBytes,
      Handles: item.Handles,
      SampleComplete: item.SampleComplete,
      RootAvailable: item.RootAvailable,
      SamplerVersion: item.SamplerVersion ?? "original-v1",
      SkippedProcesses: item.SkippedProcesses,
      session: item.session,
      at: item.at,
      GdiObjects: item.Processes?.reduce((n, p) => n + (p.GdiObjects ?? 0), 0),
      UserObjects: item.Processes?.reduce(
        (n, p) => n + (p.UserObjects ?? 0),
        0,
      ),
      CpuSeconds: item.Processes?.reduce((n, p) => n + (p.CpuSeconds ?? 0), 0),
      Gpu: item.Gpu,
      webview: item.webview,
    });
  }
const events = [];
let samplingFailures = 0;
for await (const line of createInterface({
  input: createReadStream(join(root, "events.jsonl")),
  crlfDelay: Infinity,
})) {
  if (!line.trim()) continue;
  const entry = JSON.parse(line);
  if (entry.type === "phase-ok") events.push(entry);
  if (entry.type === "resource-sampling-error") samplingFailures++;
}
const latency = events
  .filter((e) => e.type === "phase-ok")
  .map((e) => e.ms)
  .sort((a, b) => a - b);
const failures = qualification(state);
const verdict =
  state.status === "FAILED"
    ? "FAIL — campaign stopped; investigate the recorded cause"
    : state.status === "COMPLETED_NEEDS_REVIEW" &&
        !failures.length &&
        state.review?.approved === true
      ? "PASS — 48-hour qualification successfully completed"
      : "PARTIAL — testing is incomplete or final engineering review is pending";
const working = samples
    .filter((s) => s.SampleComplete !== false)
    .map((s) => s.WorkingBytes)
    .filter(Number.isFinite),
  average = (a) =>
    a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
const report = {
  verdict,
  runId: manifest.id,
  buildSHA256: manifest.binarySHA256,
  startedAt: manifest.startedAt,
  finishedAt: state.finishedAt ?? null,
  activeSeconds: (state.activeMilliseconds ?? 0) / 1000,
  wallSeconds: state.elapsedSeconds ?? 0,
  counts: state.counts,
  phases: state.phases,
  diagnosticRevisions,
  resources: {
    samples: samples.length,
    usableWorkingSamples: working.length,
    completeWorkingSamples: samples.filter(
      (s) => s.SampleComplete === true && Number.isFinite(s.WorkingBytes),
    ).length,
    legacyFiniteWorkingSamples: samples.filter(
      (s) => s.SampleComplete === undefined && Number.isFinite(s.WorkingBytes),
    ).length,
    incompleteSamples: samples.filter((s) => s.SampleComplete === false).length,
    unavailableWorkingSamples: samples.filter(
      (s) => !Number.isFinite(s.WorkingBytes),
    ).length,
    samplingFailures,
    samplerVersions: [...new Set(samples.map((s) => s.SamplerVersion))],
    startWorkingBytes: working[0] ?? null,
    averageWorkingBytes: average(working),
    peakWorkingBytes: working.length ? Math.max(...working) : null,
    finalWorkingBytes: working.at(-1) ?? null,
    phaseLatencyP50: latency.length
      ? latency[Math.floor(latency.length * 0.5)]
      : null,
    phaseLatencyP95: latency.length
      ? latency[Math.min(latency.length - 1, Math.floor(latency.length * 0.95))]
      : null,
  },
  failure: state.failure ?? null,
  qualificationIssues: failures,
  limitations: [
    "Reset framing is bounded by the existing minimum zoom (size 1, scale 1/72). Extremely tall one-photo-per-row rosters can exceed small viewports; bounded panning remains available and complete fit is not certified beyond that limit.",
    manifest.externalApplications ??
      "Legacy run: external folder dispatch was not universally isolated; see BUGS.md for the Boards suite audit. OS delivery is not certified.",
    "No 3D rendering implementation exists; actual WebView/2D canvases and themed Room navigation are tested instead.",
    "Private clipboard feed tests real UI paste/import/crop/save but bypasses Windows clipboard transport to preserve the user's clipboard.",
    "Hidden isolated optimized edition; physical focus/Alt+Tab, clean-machine deployment, real disk exhaustion, thermal sensors and unsupported GPU counters are not certified.",
    "A final leak/performance review must compare equivalent workloads and resource traces; a threshold alone is not a product defect.",
  ],
};
await writeFile(join(root, "report.json"), JSON.stringify(report, null, 2));
const rows = Object.entries(state.counts ?? {})
  .map(([k, v]) => `| ${k} | ${v} |`)
  .join("\n");
const markdown = `# ORGANISATION stress campaign\n\n**${verdict}**\n\nStart: ${manifest.startedAt}. Finish: ${state.finishedAt ?? "Still running"}.\n\nMeasured active workload: ${((state.activeMilliseconds ?? 0) / 3600000).toFixed(3)} hours; wall clock: ${((state.elapsedSeconds ?? 0) / 3600).toFixed(3)} hours. These are actual timestamps/durations, never simulated elapsed time.\n\nBuild: ${manifest.build}. SHA256: \`${manifest.binarySHA256}\`. Seed: ${manifest.randomSeed}. Stage: ${state.campaignStage ?? "initialization"}.\n\n| Completed action | Count |\n| --- | ---: |\n${rows}\n\n## Resources\n\nSamples: ${samples.length}. Working-memory bytes: start ${working[0] ?? "unavailable"}; average ${average(working) ?? "unavailable"}; peak ${working.length ? Math.max(...working) : "unavailable"}; final ${working.at(-1) ?? "unavailable"}. Full per-process CPU, handles, threads and available graphics counters are in resources.jsonl. Phase timing distributions are in report.json and events.jsonl.\n\n## Failures and repairs\n\n${state.failure ? "```\n" + state.failure.message + "\n```" : "No failure recorded in this run to date. This is not a completed 48-hour stability claim."}\n\nPrior failed/short qualifications are separate evidence. Product defects and their regression/fix/build hashes belong in BUGS.md; test locator defects must be labelled as harness defects.\n\n## Qualification and practical limits\n\n${[...failures, ...report.limitations].map((s) => "- " + s).join("\n")}\n\nAn approved final engineering review is required after the full final-build duration, restart/integrity gates, severe performance and leak review. Until then the verdict remains PARTIAL.\n`;
const samplingMarkdown = `## Sampling completeness\n\nWorking-memory statistics use ${working.length} finite snapshots from ${samples.length} recorded samples; incomplete snapshots and unavailable values are excluded rather than counted as zero. Explicitly complete snapshots: ${report.resources.completeWorkingSamples}; legacy finite snapshots with no recorded completeness metadata: ${report.resources.legacyFiniteWorkingSamples}. Legacy completeness cannot be reconstructed or certified retrospectively. Incomplete snapshots: ${report.resources.incompleteSamples}; unavailable working-memory values: ${report.resources.unavailableWorkingSamples}; sampling-command failures: ${samplingFailures}. The final working-memory value is the latest usable sample. Sampler versions: ${report.resources.samplerVersions.join(", ") || "none"}. Raw skipped-process identities/reasons and available stage timings remain in resources.jsonl; command failures remain in events.jsonl.\n\n${diagnosticRevisions.length ? "Recorded diagnostic-only revisions (application binary and workload remain separately identified):\n" + diagnosticRevisions.map((item) => "- " + item.at + ": " + item.reason).join("\n") : "No diagnostic-only revision recorded."}`;
await writeFile(
  join(root, "REPORT.md"),
  markdown.replace(
    "## Failures and repairs",
    samplingMarkdown + "\n\n## Failures and repairs",
  ),
);
console.log(
  JSON.stringify(
    {
      verdict,
      root,
      activeSeconds: report.activeSeconds,
      counts: state.counts,
    },
    null,
    2,
  ),
);
