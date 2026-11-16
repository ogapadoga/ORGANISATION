const key = "organisation.v3.catalogue.initial-frame.v1";

/** A presentation-only first visit flag, scoped to the library's WebView profile. */
export function claimInitialFrame(
  storage: Pick<Storage, "getItem" | "setItem">,
  size: number,
) {
  try {
    if (storage.getItem(key)) return false;
    storage.setItem(key, "done");
    // Existing custom zooms are already deliberate, even on the first V3 visit.
    return size === 96;
  } catch {
    // If browser storage is unavailable, preserve the saved camera preference.
    return false;
  }
}
