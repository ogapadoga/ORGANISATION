# Notes crash-draft recovery

This upgrade is limited to the Keep-style Notes editor. It keeps ORGANISATION's existing `ProjectNote` fields and native note validation/revision boundary. No schema, archive signature, backup format, application identifier or unrelated editor draft format changes.

## Compatible storage and isolation

The existing primary storage key `organisation-keep-drafts` and `recoveryDrafts.configure(name)` key selection are unchanged. The array still contains `{kind:"project_note",base:ProjectNote|null,draft:ProjectNote}` envelopes. Valid existing entries load without migration. Notes currently belongs to one native library per edition/profile; the default key does not encode a filesystem path. Configured namespaces stay separate, and native desktop/laptop WebView profiles remain separate. Debug DATA_DIR alone must not be treated as frontend-storage isolation: test libraries use dedicated namespaces/browser profiles.

Every envelope and nested note is validated before recovery: UUIDs, text/code-point and encoded size limits, checklist IDs/text/booleans/uniqueness, labels, colour/state, pinning and safe nonnegative integers. Invalid/unknown envelopes, nested data and ambiguous duplicate IDs are retained and excluded individually; valid sibling drafts remain available. Native validation and optimistic revision checks are still authoritative.

Before any mutation of a mixed readable collection, its exact original localStorage string is copied to a verified `${namespace}:unreadable-original` snapshot key. Changed unreadable payloads can receive additional uniquely named snapshots. Snapshots and invalid entries are not silently deleted. If the original cannot be retained, mutation fails. Primary valid entries retain the old format; snapshot keys are supplemental recovery evidence, not another app's format.

If the whole JSON cannot be parsed, the primary raw string is left byte-for-byte unchanged and all mutations refuse. The warning explicitly says automatic recovery is unavailable; it does not claim intact siblings can be recovered from unparsable JSON. A non-array whole store also refuses automatic mutation. Retained snapshots consume localStorage quota and are not automatically pruned.

## Saves, recovery and close

Read/write/quota/removal failures return explicit failure and show a warning. Writes and removals are read back for verification. Typing stays in the open editor on failure; copy current edits before closing or retry after freeing storage. A native save can succeed while recovery cleanup fails: the status distinguishes these outcomes, retains the editor, and retries cleanup without resaving an already committed note.

Acknowledgements compare note content while accounting for backend revision/timestamp updates. They retain newer typing and empty edits, rebase newer pending content, ignore obsolete acknowledgements and cannot clear an older stored value after a failed newer write. Returning to prior text is retained until a corresponding native acknowledgement.

Recovered editors start dirty, so close/flush saves recovery even without additional typing. A revision conflict still creates a new UUID/revision-zero copy rather than overwriting the newer saved note. The original conflicting recovery entry is retained until that copy is durably acknowledged by native Notes save. Failed copy save or source discard keeps recovery/error state; cleanup retry does not create another native copy.

The existing native close chain remains `onCloseRequested -> flushWorkspaceTasks -> flushFeedback -> flushKeepNotes -> settings flush -> destroy`. Tests run this production hook with mocked native window and Notes IPC: it waits for pending saves, refuses destruction on save/cleanup failure and permits retry. This is automated integration coverage, not a new observed Windows close smoke.

## Verification evidence and limits

See `evidence/notes-recovery.json` and the leading BUILD_REPORT entry for exact checks/build hashes. Browser screenshots exercise the actual production Notes React components, codec and localStorage, with note load/save IPC explicitly mocked. A valid recovered draft and warning render together; after acknowledgement, unreadable entries and the exact original snapshot remain. Native Rust tests separately verify validation, stale revision rejection, library separation and saving a new UUID conflict copy while preserving the newer saved note.

The UI cannot guarantee persistence when browser storage and native saves both fail; it retains in-memory typing, reports the failure and prevents a successful close claim. External storage/profile deletion, hostile cross-tab writers and endurance behavior are not certified. Whole malformed JSON requires manual recovery rather than guessed parsing. Existing normal/laptop/intake/restore/qualification executables remain separate; an old immutable campaign does not qualify the new build.
