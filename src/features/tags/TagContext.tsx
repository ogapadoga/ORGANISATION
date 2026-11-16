import { createContext, useContext, useRef, useState, useEffect } from "react";
import type { Tag, ChipVisibility } from "./types";
import type { Portrait } from "../../types/domain";
export const TagContext = createContext<{
  tags: Map<string, Tag>;
  visibility: ChipVisibility;
  onOpen: (id: string) => void;
  onManage: (portrait: Portrait) => void;
} | null>(null);
export function CardTags({ portrait }: { portrait: Portrait }) {
  const context = useContext(TagContext);
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const visibility = context?.visibility;
  const hasTags = !!portrait.tagIds?.length;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWide(el.clientWidth >= 170));
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibility, hasTags]);
  if (!context || context.visibility === "hide") return null;
  const tags = (portrait.tagIds ?? []).flatMap((id) =>
    context.tags.has(id) ? [context.tags.get(id)!] : [],
  );
  if (!tags.length) return null;
  const limit = { first: 1, three: 3, all: wide ? 6 : 3 }[context.visibility];
  return (
    <div
      ref={ref}
      className={`card-tags card-tags-${context.visibility} ${wide ? "card-tags-wide" : ""}`}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="tag-visible-chips">
        {tags.slice(0, limit).map((t) => (
          <button
            className="tag-chip"
            key={t.id}
            title={t.name}
            onClick={() => context.onOpen(t.id)}
          >
            {t.name}
          </button>
        ))}
      </div>
      {tags.length > limit && (
        <button
          className="tag-chip tag-more"
          onClick={() => context.onManage(portrait)}
          aria-label={`Manage all ${tags.length} collections for ${portrait.displayName}`}
        >
          +{tags.length - limit}
        </button>
      )}
    </div>
  );
}
