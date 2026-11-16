# Notification and error handling review

Prompt 9 replaces catalogue and Boards toasts with one shared store. Three
notifications are visible; overflow waits in FIFO order so persistent failures
are not discarded. Info/success timers start on display, pause for hover or
focus (including overlapping hover/focus), and resume with remaining time.
Warnings/errors require dismissal. Existing setNotice(string) sends info.

userMessage handles Error, strings and message-bearing IPC objects. Known busy,
permission, disk-space and unavailable-command errors have plain-language text;
unknown useful messages retain their detail. Opaque objects use a fallback.
Dialogs retain inline errors and their existing save/retry paths. Notification
error paths explicitly use error severity, including settings, navigation,
imports, folders, photo/name changes and catalogue operations.

## Silent rejection review

The old count of 12 in the handover is historical. The current checkout had nine
literal catch(() => undefined) handlers, two empty Notes handlers, and one
listener-cleanup rejection handler. All 12 intentionally avoid duplicate
reporting; each now has an inline explanation:

- Settings: settingsWriter background flush, useCatalogue pagehide flush,
  useAppModel background flush and useAppActions openSettings. The writer
  reports errors and retains pending edits; failed flush never opens Settings.
- Catalogue initial reload: reload displays the current read failure.
- Catalogue listener cleanup: registration failure is reported separately.
- Feedback autosave and Retry: the draft writer displays failure and retains edits.
- Notes autosave and Save now: flush displays failure and retains recovery data.
- Studio initial refresh: loadError is displayed by the Power UI.
- Review Add collection: power.task displays the mutation failure.

The background folder-status probe is also intentionally quiet and documented:
it clears the throttle entry on failure so a later probe can retry. Explicit
folder actions report their failures. No reviewed handler required a new report
path, and no persistence or close barrier was removed.

## Verification

Run npm run verify, the portable/native/workflow checks in the UI handover,
and scripts/native-notifications.mjs. Native checks use only marked disposable
profiles. Local logs and screenshot receipts are under evidence/prompt9 and
evidence/stabilization. The commit body records the final results.

The active native harness and Zen check now count catalogue `.section` regions
explicitly, excluding the new Notifications region. The original section-count
assertions remain unchanged. App regression tests exclude that same named region.
