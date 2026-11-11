# Durable replacement restore and retained-work startup protection

Replace uses a local filesystem transaction for `catalogue.sqlite3`, any remaining `catalogue.sqlite3-wal` / `-shm`, and the flat managed `thumbnails` directory. It does not change archive signature `ORGANISATIONBK1`, schema 7, Merge semantics, or three-column arrangement transfer. Existing archives continue through the same verified extraction and migration path. The bounded intake helper is unchanged.

## Startup and ownership

Existing desktop/laptop identifiers and normal data-root rules remain: normal builds use the edition-specific local application directory; debug-only overrides and explicitly marked stress roots retain their existing gates. For packaged-launcher AppData file redirection, the existing catalogue file's canonical parent is now resolved before opening SQLite. Root, ancestor and boundary checks reject symbolic links, Windows reparse points, non-directory ancestors and invalid path types. Only `NotFound` means absent; permission and other I/O failures stop the operation.

A lifetime `library.lock` OS lock is held in the resolved root before recovery or SQLite initialization. A second cooperating instance cannot open that library; another root remains independent. Old executables do not participate in this new lock: active SQLite readers cause checkpoint refusal, and Windows handles that prevent renaming cause recoverable failure rather than forced replacement. Close older instances before restoring.

An in-process read/write barrier covers native photo imports/crops/cleanup, intake, storage work and backup copies. Replace holds the writer and catalogue mutex through swap and recovery/reopen; database-only commands serialize on that mutex. Open photo drafts must be finished/cancelled first. Merge/arrangement retain their existing database transactions and a shared file-operation barrier.

## Restore protocol

1. Verify the archive and create the existing verified safety backup. Refuse an unsafe target, busy checkpoint or open photo drafts.
2. Under exclusive ownership, check `wal_checkpoint(TRUNCATE)` and close the live connection. Required WAL data is consolidated into the main database; any sidecars still present are included in the transaction.
3. Copy the path-adjusted replacement database and photos to unique same-library staging names, flushing each file. Capture SHA-256 inventories of the previous database/sidecars/media and replacement pair.
4. Create and flush a typed, bounded `restore-transaction.json` intent before the first swap. Journal content supplies no arbitrary paths: only a validated token and inventories; all transaction paths are derived from fixed local names.
5. Move old components aside, then place the new database and media. Windows moves use `MOVEFILE_WRITE_THROUGH` and refuse occupied destinations. Verify the published pair against its inventory, then create and flush the exact commit marker.
6. Run the same recovery boundary used by startup. Without a commit marker, establish the entire previous pair before changing anything, quarantine replacement components and put the previous components back. Fingerprints distinguish not-yet-moved files from already-restored files, allowing interrupted rollback to replay. With a valid commit marker, verify the complete replacement pair, retry the marker flush (including the case where a prior flush failed), and finish the commit. Remove intent only after the outcome is established, then open the repository. Committed previous copies and recovery/quarantine data remain; no automatic pruning is added.

A partial/unreadable/malformed journal or marker, mismatched inventory, missing previous component, unsafe path or inability to inspect a path retains saved files and reports an actionable recovery error. It never guesses an outcome or creates a substitute catalogue. The existing loading/error interface receives the startup error; demo initialization and migrations are not run on that error.

Missing or zero-length catalogues are fresh only when no retained media, backups, SQLite sidecars, migration backups or restore/recovery evidence remain. Empty managed directories alone permit fresh initialization.

## Verification and limits

Automated native tests use generated libraries under `test-data/restore-durable/fixtures`. They exercise swap boundaries, rollback interruption, committed completion, repeated replay, real SQLite WAL-backed rows, missing/empty versus fresh storage, malformed/unreadable records, junctions and invalid path types, separate-process locking, busy-reader refusal, a real Replace archive round trip and existing Merge/old-archive/arrangement regressions. Unrepairable malformed/mismatched fixture records are retained there for inspection.

These are native Rust/process tests, not GUI observations. No live catalogue, personal media or normal release startup is used. No abrupt native GUI process termination or hardware power-loss/filesystem-failure simulation is claimed; swap/rollback interruption states are constructed deterministically through the actual transaction filesystem operations. Flush and Windows write-through operations are checked, but depend on the storage device/filesystem honoring them. Path checks and the library lock protect cooperating application instances; hostile external path replacement between validation and filesystem calls is not proven impossible. Hashing all managed photos adds restore/recovery I/O, and retained prior copies consume disk space until explicitly handled. The old immutable qualification campaign does not qualify a new executable.
