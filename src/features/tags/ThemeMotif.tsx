export function ThemeMotif({ motif }: { motif: string }) {
  return (
    <svg
      className="theme-motif"
      viewBox="0 0 300 160"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth=".8"
    >
      {motif === "moon" && (
        <>
          <circle cx="150" cy="80" r="58" />
          <path d="M159 28a53 53 0 1 0 0 104 43 43 0 0 1 0-104Z" />
          <path d="M20 80h60m140 0h60M150 8v10m0 124v10" />
          <circle cx="36" cy="80" r="3" />
          <circle cx="264" cy="80" r="3" />
        </>
      )}
      {motif === "arches" && (
        <>
          <path d="M65 150V72Q65 25 150 5q85 20 85 67v78M90 150V78q0-33 60-49 60 16 60 49v72M118 150V89q0-23 32-36 32 13 32 36v61" />
          <path d="M35 145h230M35 153h230" />
        </>
      )}
      {motif === "halo" && (
        <>
          <ellipse cx="150" cy="80" rx="90" ry="57" />
          <ellipse cx="150" cy="80" rx="73" ry="46" />
          <circle cx="150" cy="80" r="28" />
          <path d="M10 80h50m180 0h50" />
        </>
      )}
      {(motif === "botanical" || motif === "floral") && (
        <>
          <path d="M50 140Q120 45 250 20M77 106Q22 30 116 68M116 68q0-61 49-52m-9 30q49 73 76 19M81 107q66 49 91-19M193 31q22-35 66-25" />
          {motif === "floral" && (
            <>
              <circle cx="150" cy="80" r="20" />
              <ellipse cx="150" cy="80" rx="43" ry="15" />
              <ellipse cx="150" cy="80" rx="15" ry="43" />
            </>
          )}
        </>
      )}
      {motif === "geometry" && (
        <>
          <path d="M30 25h240v110H30zM50 45h200v70H50zM150 5v150M10 80h280M90 20l120 120M210 20 90 140" />
          <circle cx="150" cy="80" r="47" />
        </>
      )}
    </svg>
  );
}
