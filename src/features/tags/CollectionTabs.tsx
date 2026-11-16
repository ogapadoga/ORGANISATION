export function CollectionTabs({
  room,
  onCollections,
  onRoom,
}: {
  room: boolean;
  onCollections: () => void;
  onRoom: () => void;
}) {
  return (
    <nav className="collection-tabs" aria-label="Collection views">
      <button aria-current={!room ? "page" : undefined} onClick={onCollections}>
        Collections
      </button>
      <button aria-current={room ? "page" : undefined} onClick={onRoom}>
        Room
      </button>
    </nav>
  );
}
