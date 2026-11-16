import { useId, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";
export function ColumnMenu({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const id = useId(),
    panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        className="section-menu-button icon-button"
        aria-label={`Section actions for ${name}`}
        title={`Section actions for ${name}`}
        popoverTarget={id}
        onClick={() => {
          const rect = trigger.current?.getBoundingClientRect();
          if (rect && panel.current) {
            panel.current.style.left = `${Math.max(8, Math.min(rect.right - 260, innerWidth - 268))}px`;
            panel.current.style.top = `${Math.min(rect.bottom + 8, innerHeight - 190)}px`;
          }
        }}
      >
        <Icon name="more" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="column-menu"
        aria-label={`Column options for ${name}`}
      >
        {children}
      </div>
    </>
  );
}
