# File Safety Contract

This document is non-negotiable.

## Linked folders are read-only references

A linked folder belongs to the user, not the app.

MVP may:
- store its path;
- test whether it exists;
- open it in Explorer;
- copy the path to clipboard.

MVP must not:
- delete it;
- rename it;
- move it;
- create arbitrary files inside it;
- scan it recursively by default;
- overwrite any of its files.

## Portrait thumbnails

When a user picks a thumbnail:
- copy the image into app-owned local storage;
- keep the original untouched;
- card deletion may delete the app-owned copy only.

## Opening a folder

Never concatenate user-provided paths into shell commands.

Bad:
```text
cmd /C explorer.exe " + userPath
```

Good:
- use a fixed executable/API;
- pass path as a separate argument;
- or use a narrowly scoped official opener mechanism if it safely supports arbitrary user-selected directories.

## Missing folders

A path may be unavailable because:
- folder was renamed;
- drive letter changed;
- external disk disconnected;
- network path unavailable.

Behavior:
- retain the stored path;
- mark unavailable;
- offer `Relink Folder`;
- never silently blank the path.

## Delete card confirmation

Copy should say:

**Delete portrait card?**

`This removes the portrait from ORGANISATION. It does not delete the linked folder or its files.`

## Database

- use transactions for reordering and multi-record updates;
- back up before migrations where practical;
- never silently destroy an incompatible database;
- migration failures should stop safely with an actionable error.

## Durable replacement and startup

See [Restore recovery](RESTORE_RECOVERY.md). Before initialization, lock the resolved library and recover any known restore transaction. Do not initialize a missing/empty catalogue over retained media, backups, sidecars or recovery evidence. Retain uncertain records and saved files with an actionable error. Replace keeps the matching prior database/media pair and relevant sidecars until the outcome is established; committed previous copies are retained. Ordinary failure must never force or guess a replacement.
