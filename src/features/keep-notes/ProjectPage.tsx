import { useRef, useEffect, type ReactNode } from "react";
import { PageHeader } from "../../components/PageHeader";
import "./notes.css";
export function ProjectPage({
  title,
  project,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  project: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    root.current?.focus();
  }, []);
  return (
    <section
      ref={root}
      tabIndex={-1}
      className="keep-notes-page"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !busy) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header className="keep-notes-page-header">
        <PageHeader title={title} description={project} />
        <button disabled={busy} onClick={onClose}>
          Back to portraits
        </button>
      </header>
      {children}
    </section>
  );
}
