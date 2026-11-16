import type { Notify } from "../../state/notifications";
import { userMessage } from "../../services/errors";
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { nameError, renameCard, type NameTarget } from "./service";

interface Draft {
  target: NameTarget;
  value: string;
  saving: boolean;
  error: string;
}
export interface NameEditingMode {
  enabled: boolean;
  toggle: () => void;
  draft: Draft | null;
  status: string;
  begin: (target: NameTarget) => void;
  change: (value: string) => void;
  finish: (target?: NameTarget, keepOnError?: boolean) => Promise<void>;
  cancel: (target: NameTarget) => void;
  leave: (target: NameTarget) => void;
}
export const NameEditingContext = createContext<NameEditingMode | null>(null);
const same = (a: NameTarget, b: NameTarget) =>
  a.kind === b.kind && a.id === b.id;

export function useNameEditing(
  available: boolean,
  enabled: boolean,
  toggle: () => void,
  onSaved: (target: NameTarget) => Promise<void>,
  onNotice: Notify,
): NameEditingMode {
  const [draft, setDraft] = useState<Draft | null>(null);
  const current = useRef<Draft | null>(null);
  const update = useCallback((value: Draft | null) => {
    current.current = value;
    setDraft(value);
  }, []);
  const finish = useCallback(
    async (target?: NameTarget, keepOnError = false) => {
      const edit = current.current;
      if (!edit || edit.saving || (target && !same(edit.target, target)))
        return;
      if (edit.value.trim() === edit.target.name) {
        update(null);
        return;
      }
      const invalid = nameError(edit.target, edit.value);
      if (invalid) {
        if (keepOnError) update({ ...edit, error: invalid });
        else update(null);
        onNotice(`Name not changed. ${invalid}`);
        return;
      }
      update({ ...edit, saving: true, error: "" });
      try {
        const saved = await renameCard(edit.target, edit.value.trim());
        update(null);
        try {
          await onSaved(edit.target);
          onNotice(
            `${edit.target.kind === "portrait" ? "Name" : "Title"} saved: ${saved}.`,
          );
        } catch (error) {
          onNotice(
            `Name saved. Reopen the page to refresh it. ${userMessage(error)}`,
            "error",
          );
        }
      } catch (error) {
        if (keepOnError)
          update({ ...edit, saving: false, error: userMessage(error) });
        else update(null);
        onNotice(`Name not changed. ${userMessage(error)}`, "error");
      }
    },
    [onSaved, onNotice, update],
  );
  const active = available && enabled;
  useEffect(() => {
    if (!active) void finish();
  }, [active, finish]);
  const begin = useCallback(
    (target: NameTarget) => {
      if (!active) return;
      const edit = current.current;
      if (
        edit &&
        (same(edit.target, target) ||
          edit.saving ||
          edit.value !== edit.target.name)
      )
        return;
      const focused = document.activeElement;
      if (
        focused?.matches('input, textarea, select, [contenteditable="true"]') &&
        !focused.hasAttribute("data-name-input")
      )
        return;
      if (
        [
          ...document.querySelectorAll(
            "dialog[open], [role=dialog], [role=menu]",
          ),
        ].some((el) => el.getClientRects().length)
      )
        return;
      update({ target, value: target.name, saving: false, error: "" });
    },
    [active, update],
  );
  const cancel = useCallback(
    (target: NameTarget) => {
      if (
        current.current &&
        same(current.current.target, target) &&
        !current.current.saving
      )
        update(null);
    },
    [update],
  );
  const leave = useCallback(
    (target: NameTarget) => {
      const edit = current.current;
      if (
        edit &&
        same(edit.target, target) &&
        edit.value === edit.target.name &&
        !edit.saving
      )
        update(null);
    },
    [update],
  );
  const change = useCallback(
    (value: string) => {
      if (current.current && !current.current.saving)
        update({ ...current.current, value, error: "" });
    },
    [update],
  );
  useEffect(() => {
    if (!active) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !current.current &&
        !document.querySelector("dialog[open], [role=menu]")
      ) {
        event.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [active, toggle]);
  return {
    enabled: active,
    toggle,
    draft,
    begin,
    change,
    finish,
    cancel,
    leave,
    status: draft
      ? draft.saving
        ? `Saving ${draft.target.name}…`
        : draft.error ||
          `Editing ${draft.target.name} · Enter to save · Esc to cancel`
      : "Hover a name and type · Enter to save · Esc to exit",
  };
}
