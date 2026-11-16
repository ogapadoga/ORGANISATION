type Mode = { enabled: boolean; toggle: () => void };
export function EditingModeControl({
  installation,
  naming,
  linking,
}: {
  installation: Mode;
  naming: Mode;
  linking: Mode;
}) {
  return (
    <div className="catalogue-mode" role="group" aria-label="Mode">
      <span>Mode</span>
      <button
        aria-label="Photo Installation Mode"
        title="Photo Installation Mode"
        aria-pressed={installation.enabled}
        onClick={installation.toggle}
      >
        Photo
      </button>
      <button
        aria-label="Name Editing Mode"
        title="Name Editing Mode"
        aria-pressed={naming.enabled}
        onClick={naming.toggle}
      >
        Names
      </button>
      <button
        aria-label="Folder Linking Mode"
        title="Folder Linking Mode"
        aria-pressed={linking.enabled}
        onClick={linking.toggle}
      >
        Folders
      </button>
    </div>
  );
}
