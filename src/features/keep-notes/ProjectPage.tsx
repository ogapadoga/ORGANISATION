import type { ReactNode } from "react";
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
  return (
    <section
      className="keep-notes-page"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header className="keep-notes-page-header">
        <div>
          <span>ORGANISATION · {project}</span>
          <h1>{title}</h1>
        </div>
        <button disabled={busy} onClick={onClose}>
          Back to portraits
        </button>
      </header>
      {children}
    </section>
  );
}
