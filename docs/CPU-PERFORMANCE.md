# CPU performance milestone — version 0.2.1

Implemented 5 November 2026 in ORGANISATION V2. V1 remains read-only. This milestone covers the shared executor, batch portrait import and inbox fingerprinting. It does not claim completion of every optimization in the earlier performance roadmap.

## What changed

- `src-tauri/src/compute.rs`: one lazy process-wide native executor with a bounded 64-entry queue, foreground image-job priority, ordered result collection, panic isolation and an estimated 4 GiB image-working-memory admission budget. Automatic worker count uses the detected logical processors capped at 24. `ORGANISATION_V2_CPU_WORKERS=1..24` provides a per-process override. No additional runtime dependency, affinity, OS priority, power-plan or clock change was introduced.
- `src-tauri/src/image_batch.rs`: native batches of 1–24 new portraits. Image preparation runs concurrently; commits remain serialized in source order. UUID item keys become stable portrait IDs, so retrying an acknowledged/lost-response batch does not duplicate cards or overwrite later edits. Deleted IDs are not silently resurrected. Failed and cancelled preparation is retained only when referenced by committed records; the remaining prepared thumbnails are cleaned through existing media ownership checks.
- `src/features/jpg-import`: imports use native batches, preserve per-item successful IDs, report progress, and support Pause/Resume/Stop. Dropped-file byte payloads are limited to 32 MiB per batch. File paths from the native picker avoid JavaScript byte-array transport. Replacement of one existing portrait retains its existing pathway. Accepted imports join the existing application-close barrier; window close cancels paused imports and waits for draining.
- `src-tauri/src/fingerprints.rs`: rebuildable versioned cache in `performance-cache/fingerprints.json`. It maps SHA-256 of encoded bytes to the existing orientation-normalized RGBA pixel fingerprint. Cache hits still read/check encoded contents, so unchanged metadata alone is not trusted. Entries are bounded; corrupt or incompatible on-disk cache data is rebuilt. Cache write failures are reported to local stderr without changing the import result. The derived cache is not required in portable backups.
- Inbox scans fingerprint images in parallel, reuse cached pixel fingerprints and preserve sorted source order. Inbox processing reuses the decoded incoming image for validation and output rather than decoding it twice. Catalogue source references and imported-entry duplicate constraints are rechecked at commit. The changed-input validation error retains its priority over duplicate rejection.
- Portrait image saves and crop import/preview/commit use the foreground executor queue. Other features retain their existing execution paths. Compute and file-operation barrier acquisition have a consistent order so exclusive restore cannot deadlock behind workers waiting on the same barrier.

The memory budget governs conservative admission estimates, not a hard process RSS limit. Existing decoder and per-image size limits remain active. Disk I/O, WebView2 memory, JavaScript payload conversion, and features not yet routed through the executor are separate costs.

## Hardware and benchmark method

Windows reported an Intel Core i9-12900KF, 16 cores / 24 logical processors, approximately 64 GiB RAM, Windows 11 Pro. The CPU layout relevant to this work matches the 12900K discussed in the plan.

Fixtures: 48 deterministic, procedurally generated 2048×2560 RGB JPEGs, quality 90, on local storage. Two import rounds per worker setting. The same 104-record disposable verification catalogue was restored between rounds. A retained pre-change executable provides the serial reference; all native application and browser data is under `test-data/native-v2`.

The benchmark includes native IPC, thumbnail preparation and committed records. It does not include opening the Windows picker or JavaScript marshalling of dropped `File` objects. Native CPU time is read from the process and divided by elapsed import time to estimate average logical-core equivalents. A 16 ms browser timer measures event-loop availability; it is a proxy, not a measured search-latency percentile or a rendered-frame-rate guarantee. OS disk caches were not flushed, and the sample is two rounds rather than a statistical performance study.

## Measured calibration

| Configuration | Mean import time for 48 images | Average native logical-core equivalents | Browser timer p95, worst round |
| --- | ---: | ---: | ---: |
| Previous serial build | 8.49 s | 0.96 | about 17 ms |
| New executor, 1 worker | 12.64 s | 0.91 | 17.0 ms |
| 4 workers | 3.23 s | 3.58 | 17.0 ms |
| 8 workers | 1.86 s | 6.75 | 16.9 ms |
| 12 workers | 1.57 s | 9.17 | 17.0 ms |
| 16 workers | 1.53 s | 9.72 | 17.0 ms |
| 24 workers | 1.30 s | 16.21 | 17.1 ms |

The 24-worker result is approximately **6.53× faster** than the measured previous-build mean on this fixture. It was the fastest calibrated setting, so automatic mode permits 24 workers on this machine. Twelve workers remains a useful lower-concurrency alternative. A worker is an OS thread, not a reserved physical core; actual utilization and optimal settings depend on images, storage and other system activity. More concurrency can consume more total CPU time even while reducing elapsed time.

Previous-build inbox scans averaged 3.56 s. The first measured new cache-fill scan at 12 workers took 0.669 s; subsequent warm scans at that setting averaged 0.147 s. Warm scans at 24 workers averaged 0.117 s after excluding the first scan of each process-wide result set as recorded by the summary script. These measurements include encoded-content checks and do not claim cold-disk performance.

`evidence/cpu/summary.json` contains calculated values; per-setting JSON files retain both rounds, native CPU time, timer samples and results. Initial runs showed timing variation. One earlier serial reference attempt timed out on window close; its log is retained as `baseline-final.log`. The clean serial reference and every reported calibrated setting finished with normal close. CPU-specific GUI regressions separately verify close while paused.

## Verification

- Frontend: 272 passing tests / 60 files; formatting, lint, TypeScript and production build passed. Added regressions cover partial failure, stable-ID remaining-only retry, Pause/Resume/Stop and the accepted-work close barrier.
- Native: 133 passing release tests. New tests cover actual concurrent execution with ordered results, worker-panic recovery, content cache persistence and corruption, timestamp-independent invalidation, partial batch failure/retry, source-file preservation, pre-start cancellation and cleanup after cancellation following the first committed portrait. Strict release Clippy with warnings denied passed.
- Real native UI: image-picker response transport alone is supplied by the harness. Actual import dialog, batch processing, progress events, Pause/Resume, Stop/retry, source order, idempotent native retry, restart/restore, and close while paused are real. Generated input file hashes are checked unchanged. Results are under `evidence/cpu/native-regressions.json`.
- Final production and verification executables are built separately. Only the verification configuration overrides storage to disposable `test-data`; the delivered app retains its existing V2 identity/storage. Release identity, hashes and final preservation comparison are recorded in `evidence/cpu/delivery.json`.

## Remaining work and limits

The duplicate-search fingerprint loop and pairwise similarity algorithm, colour-index batching, contact-sheet worker rendering and search/filter workers remain future stages. The new executor prioritizes queued foreground jobs but does not preempt active image codecs. Pause prevents further launch/commit boundaries; already-running preparation can finish. Stop waits for those accepted operations before releasing the close barrier. Stable import IDs remain attached to the open dialog's retry session; a new import dialog intentionally creates a new set of IDs.

Fingerprint caching avoids repeated decoding; it does not eliminate reading all encoded source bytes during a duplicate check. Original import files, linked folders, catalogue durability, file ownership validation and restore barriers remain protected. No live V1 catalogue or live user V2 library is used by the performance benchmark.
