export function Icon({
  name,
  size = 18,
}: {
  name:
    | "search"
    | "settings"
    | "grid"
    | "plus"
    | "more"
    | "folder"
    | "sliders"
    | "zen"
    | "catalogue"
    | "collections"
    | "boards"
    | "studio"
    | "desk"
    | "notes"
    | "feedback"
    | "backup"
    | "appearance"
    | "undo"
    | "redo"
    | "filter"
    | "select"
    | "zoom"
    | "navigator"
    | "review"
    | "fullscreen"
    | "close"
    | "chevron"
    | "check"
    | "warning"
    | "info"
    | "trash"
    | "pin"
    | "archive"
    | "home";
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "catalogue" && (
        <path d="M4 3h16v18H4z M8 3v18 M11 7h6 M11 11h6" />
      )}
      {name === "collections" && <path d="M3 7h18v14H3z M6 3h12v4 M8 11h8" />}
      {name === "boards" && <path d="M3 4h18v16H3z M8 4v16 M8 10h13" />}
      {name === "studio" && <path d="M4 20h16 M6 16l6-12 6 12z M9 16h6" />}
      {name === "desk" && <path d="M3 10h18v4H3z M5 14v7 M19 14v7 M7 3h10v7" />}
      {name === "notes" && (
        <path d="M5 3h14v14l-4 4H5z M9 7h6 M9 11h6 M15 17v4" />
      )}
      {name === "feedback" && <path d="M3 4h18v13H8l-5 4z M7 8h10 M7 12h6" />}
      {name === "backup" && (
        <path d="M4 8h16v13H4z M3 3h18v5H3z M9 12h6 M12 12v5" />
      )}
      {name === "appearance" && (
        <path d="M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4 2 2 0 0 1 0-4h3a4 4 0 0 0 4-4c0-4-5-6-9-6 M7 8h.01 M11 6h.01 M6 12h.01 M17 7h.01" />
      )}
      {name === "undo" && <path d="M8 4 3 9l5 5 M3 9h11a6 6 0 0 1 0 12" />}
      {name === "redo" && <path d="m16 4 5 5-5 5 M21 9H10a6 6 0 0 0 0 12" />}
      {name === "filter" && <path d="M3 4h18l-7 8v8l-4-2v-6z" />}
      {name === "select" && (
        <path d="M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M8 12l3 3 5-6" />
      )}
      {name === "zoom" && (
        <path d="M16 16l5 5 M7 10h6 M10 7v6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0" />
      )}
      {name === "navigator" && <path d="m3 3 18 7-8 3-3 8z" />}
      {name === "review" && (
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0" />
      )}
      {name === "fullscreen" && (
        <path d="M9 3H3v6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6" />
      )}
      {name === "home" && <path d="M3 11 12 3l9 8 M5 9.5V21h5v-6h4v6h5V9.5" />}
      {name === "close" && <path d="m6 6 12 12 M6 18 18 6" />}
      {name === "chevron" && <path d="m9 5 7 7-7 7" />}
      {name === "check" && <path d="m4 12 5 5L20 6" />}
      {name === "warning" && <path d="m12 3 10 18H2z M12 9v5 M12 17h.01" />}
      {name === "info" && (
        <path d="M12 11v6 M12 7h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" />
      )}
      {name === "trash" && (
        <path d="M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7" />
      )}
      {name === "pin" && <path d="m8 3 8 0-1 6 3 4H6l3-4z M12 13v8" />}
      {name === "archive" && <path d="M3 3h18v5H3z M5 8v13h14V8 M9 12h6" />}
      {name === "search" && (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 5 5" />
        </>
      )}
      {name === "plus" && <path d="M12 5v14M5 12h14" />}
      {name === "folder" && <path d="M3 7V4h6l3 3h9v13H3Z" />}
      {name === "sliders" && (
        <>
          <path d="M3 6h18M3 12h18M3 18h18" />
          <circle cx="8" cy="6" r="2" fill="currentColor" />
          <circle cx="16" cy="12" r="2" fill="currentColor" />
          <circle cx="10" cy="18" r="2" fill="currentColor" />
        </>
      )}
      {name === "grid" && (
        <>
          <rect x="4" y="4" width="6" height="6" rx="1" />
          <rect x="14" y="4" width="6" height="6" rx="1" />
          <rect x="4" y="14" width="6" height="6" rx="1" />
          <rect x="14" y="14" width="6" height="6" rx="1" />
        </>
      )}
      {name === "settings" && (
        <>
          <path d="m10 3-.7 2.2-2 .9-2.1-.5-2 3.4 1.5 1.7v2.5L3.2 15l2 3.4 2.1-.5 2 .9.7 2.2h4l.7-2.2 2-.9 2.1.5 2-3.4-1.5-1.8v-2.5L20.8 9l-2-3.4-2.1.5-2-.9L14 3Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
      {name === "more" && (
        <>
          <circle cx="5" cy="12" r="1" fill="currentColor" />
          <circle cx="12" cy="12" r="1" fill="currentColor" />
          <circle cx="19" cy="12" r="1" fill="currentColor" />
        </>
      )}
      {name === "zen" && (
        <>
          <path d="M9 4H4v5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
        </>
      )}
    </svg>
  );
}

export type IconName = Parameters<typeof Icon>[0]["name"];
