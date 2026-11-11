import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export const PORTRAIT_DRAG_TYPE = "application/x-organisation-portrait";
export interface DragSource {
  id: string;
  ids: string[];
  sectionId: string;
  session: number;
}
export const PortraitDragContext = createContext<{
  source: DragSource | null;
  start: (id: string, sectionId: string, ids?: string[]) => void;
  end: () => void;
} | null>(null);

export function PortraitDragProvider({ children }: { children: ReactNode }) {
  const [source, setSource] = useState<DragSource | null>(null);
  const counter = useRef(0);
  const start = useCallback((id: string, sectionId: string, ids = [id]) => {
    setSource({ id, ids, sectionId, session: ++counter.current });
  }, []);
  const end = useCallback(() => setSource(null), []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") end();
    };
    window.addEventListener("dragend", end);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", escape);
    };
  }, [end]);
  const value = useMemo(() => ({ source, start, end }), [source, start, end]);
  return (
    <PortraitDragContext.Provider value={value}>
      {children}
    </PortraitDragContext.Provider>
  );
}
