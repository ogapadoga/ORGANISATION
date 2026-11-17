import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const menu = panel.current;
    if (!open || !menu) return;
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      if (!anchor) return;
      const gap = parseFloat(
        getComputedStyle(menu).getPropertyValue("--spacing-2"),
      );
      const { width, height } = menu.getBoundingClientRect();
      const top =
        anchor.bottom + gap + height <= innerHeight - gap
          ? anchor.bottom + gap
          : anchor.top - height - gap;
      menu.style.left = `${Math.max(gap, Math.min(anchor.right - width, innerWidth - width - gap))}px`;
      menu.style.top = `${Math.max(gap, Math.min(top, innerHeight - height - gap))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open]);
  return (
    <>
      <button
        ref={trigger}
        className="section-menu-button icon-button"
        aria-label={`Section actions for ${name}`}
        title={`Section actions for ${name}`}
        popoverTarget={id}
      >
        <Icon name="more" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        onToggle={(event) => setOpen(event.newState === "open")}
        className="column-menu"
        aria-label={`Column options for ${name}`}
      >
        {children}
      </div>
    </>
  );
}
