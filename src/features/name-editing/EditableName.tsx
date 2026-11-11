import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { NameEditingContext } from "./useNameEditing";
import type { NameTarget } from "./service";
import "./name-editing.css";

export function EditableName({
  target,
  children,
}: {
  target: NameTarget;
  children: ReactNode;
}) {
  const mode = useContext(NameEditingContext);
  const input = useRef<HTMLInputElement>(null);
  const active =
    mode?.enabled &&
    mode.draft?.target.id === target.id &&
    mode.draft.target.kind === target.kind;
  const finish = mode?.finish;
  const { id, kind } = target;
  useEffect(
    () => () => {
      void finish?.({ id, kind, name: "" });
    },
    [finish, id, kind],
  );
  useLayoutEffect(() => {
    if (active) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
  }, [active]);
  return (
    <span
      className="editable-name"
      data-name-id={target.id}
      data-name-kind={target.kind}
      data-name-enabled={mode?.enabled || undefined}
      data-name-editing={active || undefined}
      tabIndex={mode?.enabled ? 0 : undefined}
      onFocus={(event) => {
        if (event.target === event.currentTarget) mode?.begin(target);
      }}
      onPointerEnter={() => mode?.begin(target)}
      onPointerLeave={() => mode?.leave(target)}
      onClick={(event) => {
        if (mode?.enabled) {
          event.stopPropagation();
          mode.begin(target);
        }
      }}
      onDoubleClick={(event) => {
        if (mode?.enabled) event.stopPropagation();
      }}
      onDragStart={(event) => {
        if (mode?.enabled) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {active && mode?.draft ? (
        <input
          ref={input}
          data-name-input
          aria-label={`Edit ${target.kind === "portrait" ? "name" : "title"} for ${mode.draft.target.name}`}
          aria-invalid={!!mode.draft.error}
          title={mode.draft.error || "Enter to save · Esc to cancel"}
          spellCheck={false}
          autoComplete="off"
          readOnly={mode.draft.saving}
          value={mode.draft.value}
          onChange={(event) => mode.change(event.target.value)}
          onBlur={() => {
            void mode.finish(target);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              void mode.finish(target, true);
            }
            if (event.key === "Escape") {
              event.preventDefault();
              mode.cancel(target);
            }
          }}
        />
      ) : (
        children
      )}
    </span>
  );
}
