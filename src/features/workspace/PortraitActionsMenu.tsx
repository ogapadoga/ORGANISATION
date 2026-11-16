import {
  ActionsMenu,
  type MenuAction,
  type MenuPosition,
} from "../../components/ActionsMenu";
import type { Portrait } from "../../types/domain";
import type { useFolderActions } from "../../state/useFolderActions";

interface Props {
  portrait: Portrait;
  position?: MenuPosition;
  busy: boolean;
  folder: ReturnType<typeof useFolderActions>;
  onClose: () => void;
  onTag: (portrait: Portrait) => void;
  onDelete: (portrait: Portrait) => void;
}

export function PortraitActionsMenu({
  portrait,
  position,
  busy,
  folder,
  onClose,
  onTag,
  onDelete,
}: Props) {
  const actions: MenuAction[] = [
    {
      label: "Link Folder",
      disabled: busy,
      run: () => {
        void folder.relink(portrait);
      },
    },
    {
      label: "Delete",
      disabled: busy,
      danger: true,
      run: () => onDelete(portrait),
    },
    { label: "Collections", disabled: busy, run: () => onTag(portrait) },
  ];
  return (
    <ActionsMenu
      name={portrait.displayName}
      actions={actions}
      position={position}
      onClose={onClose}
      includeFitScreen={false}
    />
  );
}
