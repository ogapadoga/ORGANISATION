import { PhotoInstallationToggle } from "../photo-installation/PhotoInstallationToggle";
import type { PhotoInstallationMode } from "../photo-installation/usePhotoInstallation";
import type { NameEditingMode } from "./useNameEditing";
import type { FolderLinkingMode } from "../folder-linking/useFolderLinking";
import "./name-editing.css";
export function EditingModeToggles({
  installation,
  naming,
  linking,
}: {
  installation: PhotoInstallationMode;
  naming: NameEditingMode;
  linking: FolderLinkingMode;
}) {
  return (
    <div className="editing-mode-toggles">
      <PhotoInstallationToggle mode={installation} />
      <button
        className="photo-install-toggle name-edit-toggle"
        aria-label="Name Editing Mode"
        aria-pressed={naming.enabled}
        title="Hover a name and start typing"
        onClick={naming.toggle}
      >
        <span className="photo-install-switch" aria-hidden="true" />
        Name Editing Mode
        <span className="photo-install-state" aria-hidden="true">
          {naming.enabled ? "On" : "Off"}
        </span>
      </button>
      <button
        className="photo-install-toggle folder-link-toggle"
        aria-label="Folder Linking Mode"
        aria-pressed={linking.enabled}
        title="Hover a thumbnail and click to choose its folder"
        onClick={linking.toggle}
      >
        <span className="photo-install-switch" aria-hidden="true" />
        Folder Linking Mode
        <span className="photo-install-state" aria-hidden="true">
          {linking.enabled ? "On" : "Off"}
        </span>
      </button>
    </div>
  );
}
