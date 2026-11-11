import type { Tag, ThemePreset } from "./types";
import { resolveTheme, themeStyle } from "./themes";
import { ThemeMotif } from "./ThemeMotif";
export function ThemePreview({
  tag,
  presets,
  backgroundRoot,
  onOpen,
}: {
  tag: Tag;
  presets: ThemePreset[];
  backgroundRoot?: string;
  onOpen: () => void;
}) {
  const theme = resolveTheme(tag, presets);
  return (
    <button
      className="tag-preview theme-preview"
      data-header={theme.values.header}
      style={themeStyle(theme.values, backgroundRoot)}
      onClick={onOpen}
      aria-label={`Open ${tag.name}`}
    >
      <ThemeMotif motif={theme.values.motif} />
      <span>{tag.name.slice(0, 1)}</span>
      <small>{theme.name}</small>
    </button>
  );
}
