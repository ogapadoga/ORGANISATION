export const MIN_PHOTO_COLUMNS = 1;
export const MAX_PHOTO_COLUMNS = 24;

export function photoColumnCount(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_PHOTO_COLUMNS &&
    value <= MAX_PHOTO_COLUMNS
    ? value
    : null;
}

/** Separate scalar keys let rapid changes to different categories save independently. */
export function photoColumnKey(sectionId: string, focused = false) {
  return `portrait_${focused ? "focus_" : ""}columns_${sectionId}`;
}
