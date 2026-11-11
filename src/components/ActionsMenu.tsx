import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { FitScreenContext } from "../features/portrait-size/FitScreenContext";
export interface MenuPosition {
  x: number;
  y: number;
}
export interface MenuAction {
  label: string;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
}
export function ActionsMenu({
  name,
  actions,
  onClose,
  position,
  includeFitScreen = true,
}: {
  name: string;
  actions: MenuAction[];
  onClose: () => void;
  position?: MenuPosition;
  includeFitScreen?: boolean;
}) {
  const fitOnScreen = useContext(FitScreenContext);
  const menuActions =
    includeFitScreen && fitOnScreen
      ? [{ label: "Fit on Screen", run: fitOnScreen }, ...actions]
      : actions;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current
      ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!position || !menu) return;
    const place = () => {
      const gap = 6,
        margin = 8;
      const { width, height } = menu.getBoundingClientRect();
      const x =
        position.x + gap + width > window.innerWidth - margin
          ? position.x - width - gap
          : position.x + gap;
      const y =
        position.y + gap + height > window.innerHeight - margin
          ? position.y - height - gap
          : position.y + gap;
      menu.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - width - margin))}px`;
      menu.style.top = `${Math.max(margin, Math.min(y, window.innerHeight - height - margin))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [position]);
  useEffect(() => {
    if (!position) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target))
        onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [position, onClose]);
  return (
    <div
      className="menu-backdrop"
      onClick={onClose}
      style={
        position
          ? { pointerEvents: "none", background: "transparent" }
          : undefined
      }
    >
      <div
        className="context-menu"
        role="menu"
        aria-label={`Actions for ${name}`}
        ref={ref}
        style={
          position
            ? {
                position: "fixed",
                left: position.x + 6,
                top: position.y + 6,
                width: "max-content",
                maxWidth: "calc(100vw - 16px)",
                overflowWrap: "anywhere",
                pointerEvents: "auto",
              }
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
          if (["ArrowDown", "ArrowUp", "Tab"].includes(e.key)) {
            e.preventDefault();
            const buttons = Array.from(
              ref.current?.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              ) ?? [],
            );
            const index = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            buttons[
              (index +
                (e.key === "ArrowUp" || e.shiftKey ? -1 : 1) +
                buttons.length) %
                buttons.length
            ]?.focus();
          }
        }}
      >
        <p>{name}</p>
        {menuActions.map((a) => (
          <button
            key={a.label}
            role="menuitem"
            className={a.danger ? "error" : ""}
            disabled={a.disabled}
            onClick={() => {
              onClose();
              a.run();
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}
