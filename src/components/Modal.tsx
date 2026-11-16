import { Icon } from "./Icon";
import {
  useEffect,
  useRef,
  type ReactNode,
  type KeyboardEventHandler,
} from "react";
export function Modal({
  title,
  onClose,
  children,
  className,
  onKeyDown,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDialogElement>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef(document.activeElement);
  useEffect(() => {
    const dialog = ref.current;
    const returnFocus = opener.current;
    const reactAutofocus = dialog?.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
    dialog?.showModal();
    const target =
      dialog?.querySelector<HTMLElement>("[data-autofocus], [autofocus]") ??
      reactAutofocus ??
      dialog?.querySelector<HTMLElement>(
        "input:not([type=hidden]):not(:disabled), textarea:not(:disabled), select:not(:disabled)",
      ) ??
      dialog?.querySelector<HTMLElement>('[aria-label="Close dialog"]');
    target?.focus({ preventScroll: true });
    return () => {
      dialog?.close();
      if (
        returnFocus instanceof HTMLElement &&
        returnFocus.isConnected &&
        returnFocus.getClientRects().length
      )
        returnFocus.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key !== "Tab") return;
        const targets = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "button, input, select, textarea, a[href], [tabindex]",
          ),
        ).filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.matches(":disabled") &&
            element.getClientRects().length,
        );
        const first = targets[0],
          last = targets.at(-1);
        if (!first || !last) {
          event.preventDefault();
          return;
        }
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <button type="button" aria-label="Close dialog" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
