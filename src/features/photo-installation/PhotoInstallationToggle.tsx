import type { PhotoInstallationMode } from "./usePhotoInstallation";
import "./photo-installation.css";

export function PhotoInstallationToggle({
  mode,
}: {
  mode: PhotoInstallationMode;
}) {
  return (
    <button
      className="photo-install-toggle"
      aria-label="Photo Installation Mode"
      aria-pressed={mode.enabled}
      title="Hover a thumbnail and press Ctrl+V to paste a screenshot"
      onClick={mode.toggle}
    >
      <span className="photo-install-switch" aria-hidden="true" />
      Photo Installation Mode
      <span className="photo-install-state" aria-hidden="true">
        {mode.enabled ? "On" : "Off"}
      </span>
    </button>
  );
}
