import "./folder-link-cue.css";

// Inline border colour keeps the warning visible through theme and hover styles.
// The separate overlay sits above photo tinting and below the card actions.
export const unlinkedFolderBorder = { borderColor: "#df4444", borderWidth: 1 };

export function FolderLinkCue() {
  return <span className="folder-link-cue" aria-hidden="true" />;
}
