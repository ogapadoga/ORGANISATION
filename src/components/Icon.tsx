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
    | "zen";
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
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
