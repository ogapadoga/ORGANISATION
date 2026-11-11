import type { ThemeValues } from "./themes";
import { roomImageUrl } from "./themes";

export function RoomBackdrop({
  values,
  backgroundRoot,
}: {
  values: ThemeValues;
  backgroundRoot?: string;
}) {
  const source = roomImageUrl(values, backgroundRoot);
  if (!source) return null;
  return (
    <div className="room-backdrop" aria-hidden="true">
      <img
        src={source}
        alt=""
        draggable={false}
        style={{
          objectPosition: `${values.backgroundX}% ${values.backgroundY}%`,
          transform: `scale(${values.backgroundZoom / 100})`,
          transformOrigin: `${values.backgroundX}% ${values.backgroundY}%`,
        }}
      />
      <span
        className="room-backdrop-shade"
        style={{
          backgroundColor: values.background,
          opacity: values.backgroundDim / 100,
        }}
      />
    </div>
  );
}
