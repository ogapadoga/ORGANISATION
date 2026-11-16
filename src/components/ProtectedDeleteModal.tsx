import {
  Fragment,
  useId,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Modal } from "./Modal";

/** A per-operation intent check. It never invokes the destructive action. */
export function DeleteWordGuard({
  children,
  onClose,
  description,
}: {
  children: ReactNode;
  onClose: () => void;
  description: string;
}) {
  const [word, setWord] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const hint = useId();
  if (unlocked) return <Fragment key="final-confirmation">{children}</Fragment>;
  return (
    <Modal key="delete-word" title="Type Delete to continue" onClose={onClose}>
      <p className="delete-name">{description}</p>
      <p id={hint}>
        Type <strong>Delete</strong> exactly as shown. You will then see a
        separate confirmation before anything is deleted.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (word !== "Delete") return;
          setWord("");
          setUnlocked(true);
        }}
      >
        <label>
          Type Delete
          <input
            autoFocus
            data-autofocus
            type="text"
            value={word}
            onChange={(event) => setWord(event.target.value)}
            aria-describedby={hint}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={32}
          />
        </label>
        <div className="dialog-footer">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={word !== "Delete"}
          >
            Continue to confirmation
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ProtectedDeleteModal(props: ComponentProps<typeof Modal>) {
  return (
    <DeleteWordGuard
      key={props.title}
      description={props.title}
      onClose={props.onClose}
    >
      <Modal {...props} />
    </DeleteWordGuard>
  );
}
