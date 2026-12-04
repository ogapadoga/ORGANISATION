import { useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { useCtrlWheelSize } from "../portrait-size/useCtrlWheelSize";
import type { CardProps } from "../../components/PortraitCard";
import type { CataloguePageInfo } from "../../services/catalogue";
import type { Portrait, Section } from "../../types/domain";
import { RoomBackdrop } from "../tags/RoomBackdrop";
import { TagContext } from "../tags/TagContext";
import { ThemeMotif } from "../tags/ThemeMotif";
import { resolveTheme, themeRatio, themeStyle } from "../tags/themes";
import { chipHeight, type TagSnapshot } from "../tags/types";
import { VirtualPeople } from "../tags/VirtualPeople";
import { themePagePeople } from "./filter";
import type { ThemePage } from "./types";
import "./themePages.css";

const THEME_PAGE_SIZE_LIMITS = { min: 72, max: 240 };

function listNames(names: string[], joiner: "or" | "and") {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${joiner} ${names[names.length - 1]}`;
}

export function ThemePageView({
  page,
  tags,
  people,
  sections,
  pages,
  tabs,
  selectedId,
  cardProps,
  onBack,
  onSettings,
}: {
  page: ThemePage;
  tags: TagSnapshot;
  people: Portrait[];
  sections: Section[];
  pages: CataloguePageInfo[];
  tabs: ReactNode;
  selectedId: string | null;
  cardProps: Omit<CardProps, "portrait" | "selected">;
  onBack: () => void;
  onSettings: () => void;
}) {
  const [query, setQuery] = useState("");
  const [column, setColumn] = useState("");
  const tagContext = useContext(TagContext);
  const tagById = useMemo(
    () => new Map(tags.tags.map((tag) => [tag.id, tag])),
    [tags.tags],
  );
  const firstTag = tagById.get(page.showTagIds[0] ?? "");
  const theme = resolveTheme(
    page.themeId
      ? { themeId: page.themeId, overrides: {} }
      : (firstTag ?? { themeId: "minimal", overrides: {} }),
    tags.presets,
  );
  const v = theme.values;
  // Ctrl + wheel zoom lasts while this page is open; the theme keeps its size.
  const worldRef = useRef<HTMLElement>(null);
  const [zoomSize, setZoomSize] = useState<number | null>(null);
  const cardSize = zoomSize ?? v.cardSize;
  useCtrlWheelSize(worldRef, cardSize, setZoomSize, THEME_PAGE_SIZE_LIMITS);
  const { people: members, columns } = useMemo(
    () => themePagePeople(page, people, sections, pages),
    [page, people, sections, pages],
  );
  const activeColumn = columns.some((c) => c.section.id === column)
    ? column
    : "";
  const needle = query.trim().toLowerCase();
  const shown = members.filter(
    (p) =>
      (!activeColumn || p.sectionId === activeColumn) &&
      `${p.displayName} ${p.notes}`.toLowerCase().includes(needle),
  );
  const home = useMemo(
    () => new Map(columns.map((c) => [c.section.id, c] as const)),
    [columns],
  );
  const shownNames = page.showTagIds
    .map((id) => tagById.get(id)?.name)
    .filter((name): name is string => !!name);
  const hiddenNames = page.hideTagIds
    .map((id) => tagById.get(id)?.name)
    .filter((name): name is string => !!name);
  return (
    <main
      ref={worldRef}
      className="tag-world theme-page-world"
      data-theme={theme.id}
      data-header={v.header}
      data-frame={v.frame}
      data-texture={v.texture}
      data-room-image={v.backgroundImage ? "true" : undefined}
      style={themeStyle(v, tags.backgroundRoot)}
      aria-label={`Theme Page ${page.name}`}
    >
      <RoomBackdrop values={v} backgroundRoot={tags.backgroundRoot} />
      <div className="theme-page-tabs">{tabs}</div>
      <div className="tag-world-nav">
        <button onClick={onBack}>← Catalogue</button>
        <span>ORGANISATION / THEME PAGES</span>
        <div>
          <button onClick={onSettings}>Theme Page settings</button>
        </div>
      </div>
      <header className="tag-world-header">
        <ThemeMotif motif={v.motif} />
        <span className="tag-eyebrow">
          {members.length} {members.length === 1 ? "PERSON" : "PEOPLE"} ·
          FILTERED BY TAGS
        </span>
        <h1>{page.name}</h1>
        <p className="theme-page-rule">
          {shownNames.length
            ? `Showing people tagged ${listNames(shownNames, page.matchMode === "all" ? "and" : "or")}`
            : "No tags chosen yet"}
          {hiddenNames.length
            ? ` · hiding ${listNames(hiddenNames, "or")}`
            : ""}
          . People stay in their own pages.
        </p>
      </header>
      {members.length > 0 && (
        <div className="tag-world-tools theme-page-tools">
          <input
            aria-label="Search Theme Page people"
            placeholder="Search people…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <nav className="theme-page-columns" aria-label="Home columns">
            <button
              type="button"
              aria-pressed={!activeColumn}
              onClick={() => setColumn("")}
            >
              All · {members.length}
            </button>
            {columns.map((c) => (
              <button
                type="button"
                key={c.section.id}
                aria-pressed={activeColumn === c.section.id}
                title={`${c.pageName} · ${c.section.name}`}
                onClick={() => setColumn(c.section.id)}
              >
                <i style={{ background: c.section.color }} />
                {pages.length > 1 ? `${c.pageName} · ` : ""}
                {c.section.name} · {c.count}
              </button>
            ))}
          </nav>
        </div>
      )}
      {shown.length ? (
        <VirtualPeople
          key={`${page.id}-${query}-${activeColumn}`}
          people={shown}
          size={cardSize}
          gap={
            v.gap *
            (v.density === "compact" ? 0.8 : v.density === "spacious" ? 1.2 : 1)
          }
          columns={v.columns}
          ratio={themeRatio(v)}
          padding={v.padding}
          extraHeight={
            v.nameSize * 2.8 +
            chipHeight(tagContext?.visibility ?? "hide") +
            20 +
            (v.frame === "gallery" ? 14 : v.frame === "editorial" ? 12 : 0) +
            14
          }
          selectedId={selectedId}
          cardProps={{ ...cardProps, reorderEnabled: false }}
          caption={(p) => {
            const c = home.get(p.sectionId);
            return c ? (
              <small className="tag-source">
                <i style={{ background: c.section.color }} />
                {pages.length > 1 ? `${c.pageName} · ` : ""}
                {c.section.name}
              </small>
            ) : null;
          }}
        />
      ) : (
        <div className="tag-empty">
          <h2>
            {!page.showTagIds.length
              ? "Choose tags to fill this page"
              : members.length
                ? "No people match this search"
                : "Nobody has these tags yet"}
          </h2>
          <p>
            People appear here as soon as they are tagged anywhere in the
            catalogue.
          </p>
          <button onClick={onSettings}>Choose tags</button>
        </div>
      )}
    </main>
  );
}
